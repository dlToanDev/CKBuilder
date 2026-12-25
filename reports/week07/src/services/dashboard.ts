// Read models for the dashboard. Every number is computed from the stored requests; there is
// no sample data anywhere, so an empty database gives zeros and nulls.

import type { Db } from "../database/schema.js";
import { shannonsToCkb } from "../fiber/week06.js";
import { PAID_STATUSES } from "../payments/state-machine.js";
import { API_IDS, type ApiId, type RequestStatus } from "../types/domain.js";

const PAID = PAID_STATUSES.map((s) => `'${s}'`).join(",");

export function readStats(db: Db) {
  const totals = db
    .prepare<[], { total: number; paid: number; invoiced: number; completed: number; open: number }>(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(status IN (${PAID})), 0) AS paid,
              COALESCE(SUM(status <> 'CREATED'), 0) AS invoiced,
              COALESCE(SUM(status = 'COMPLETED'), 0) AS completed,
              COALESCE(SUM(status IN ('PAYMENT_REQUIRED','PAYMENT_PENDING')), 0) AS open
       FROM api_requests`,
    )
    .get()!;
  // Summed with BigInt, so the totals are exact whatever their size.
  let revenue = 0n;
  let fees = 0n;
  let feeCount = 0;
  const durations: number[] = [];
  const settled = db
    .prepare<[], { amount: string; fee: string | null; duration: number | null }>(
      "SELECT verified_amount_shannons AS amount, fee_shannons AS fee, duration_ms AS duration FROM payments WHERE status = 'SETTLED'",
    )
    .all();
  for (const row of settled) {
    revenue += BigInt(row.amount);
    if (row.fee !== null) {
      fees += BigInt(row.fee);
      feeCount++;
    }
    if (row.duration !== null) durations.push(row.duration);
  }
  const closed = totals.invoiced - totals.open;
  return {
    totalRequests: totals.total,
    paidRequests: totals.paid,
    completedRequests: totals.completed,
    awaitingPayment: totals.open,
    revenueCkb: shannonsToCkb(revenue),
    revenueShannons: revenue.toString(),
    routingFeesCkb: feeCount ? shannonsToCkb(fees) : null,
    paymentsWithKnownFee: feeCount,
    averageSettlementMs: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
    paymentsWithKnownDuration: durations.length,
    /** Paid ÷ requests whose payment is decided (paid, expired or failed). */
    paymentSuccessRate: closed ? totals.paid / closed : null,
  };
}

const RANGES = {
  "1h": { bucketMs: 5 * 60_000, buckets: 12 },
  "24h": { bucketMs: 60 * 60_000, buckets: 24 },
  "7d": { bucketMs: 24 * 60 * 60_000, buckets: 7 },
} as const;
export type ActivityRange = keyof typeof RANGES;
export const ACTIVITY_RANGES = Object.keys(RANGES) as [ActivityRange, ...ActivityRange[]];

export function readActivity(db: Db, range: ActivityRange, now = Date.now()) {
  const { bucketMs, buckets } = RANGES[range];
  // Day buckets start at local midnight, shorter ones on the round hour or five minutes.
  const offset = range === "7d" ? new Date(now).getTimezoneOffset() * 60_000 : 0;
  const lastStart = Math.floor((now - offset) / bucketMs) * bucketMs + offset;
  const firstStart = lastStart - (buckets - 1) * bucketMs;
  const series = Array.from({ length: buckets }, (_, i) => ({
    start: new Date(firstStart + i * bucketMs).toISOString(),
    paid: 0,
    unpaid: 0,
  }));
  const usage = new Map<ApiId, { requests: number; paid: number }>(API_IDS.map((id) => [id, { requests: 0, paid: 0 }]));
  const rows = db
    .prepare<[number], { api_id: ApiId; created_at: number; paid: 0 | 1 }>(
      `SELECT api_id, created_at, status IN (${PAID}) AS paid FROM api_requests WHERE created_at >= ?`,
    )
    .all(firstStart);
  for (const row of rows) {
    const bucket = series[Math.floor((row.created_at - firstStart) / bucketMs)];
    if (bucket) bucket[row.paid ? "paid" : "unpaid"]++;
    const api = usage.get(row.api_id);
    if (api) {
      api.requests++;
      api.paid += row.paid;
    }
  }
  return { range, bucketMs, series, usage: [...usage].map(([api, counts]) => ({ api, ...counts })) };
}

export interface TransactionQuery {
  status?: RequestStatus;
  api?: ApiId;
  search?: string;
  page: number;
  pageSize: number;
}

export function listTransactions(db: Db, query: TransactionQuery) {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (query.status) {
    where.push("r.status = ?");
    params.push(query.status);
  }
  if (query.api) {
    where.push("r.api_id = ?");
    params.push(query.api);
  }
  if (query.search) {
    const pattern = `%${query.search.replace(/[\\%_]/g, "\\$&")}%`;
    where.push("(r.id LIKE ? ESCAPE '\\' OR i.payment_hash LIKE ? ESCAPE '\\')");
    params.push(pattern, pattern);
  }
  const from = `FROM api_requests r LEFT JOIN invoices i ON i.request_id = r.id LEFT JOIN payments p ON p.request_id = r.id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
  const { total } = db.prepare<unknown[], { total: number }>(`SELECT COUNT(*) AS total ${from}`).get(...params)!;
  const rows = db
    .prepare<unknown[], {
      id: string; api_id: ApiId; status: RequestStatus; amount_shannons: string; created_at: number;
      payment_hash: string | null; fee_shannons: string | null; duration_ms: number | null;
    }>(
      `SELECT r.id, r.api_id, r.status, r.amount_shannons, r.created_at, i.payment_hash, p.fee_shannons, p.duration_ms
       ${from} ORDER BY r.created_at DESC, r.rowid DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, query.pageSize, (query.page - 1) * query.pageSize);
  return {
    total,
    page: query.page,
    pageSize: query.pageSize,
    pages: Math.max(1, Math.ceil(total / query.pageSize)),
    items: rows.map((row) => ({
      requestId: row.id,
      api: row.api_id,
      status: row.status,
      paymentHash: row.payment_hash,
      amountCkb: shannonsToCkb(BigInt(row.amount_shannons)),
      feeCkb: row.fee_shannons === null ? null : shannonsToCkb(BigInt(row.fee_shannons)),
      durationMs: row.duration_ms,
      createdAt: new Date(row.created_at).toISOString(),
    })),
  };
}
