import { assertTransition } from "../payments/state-machine.js";
import type {
  ApiRequestRow,
  EventRow,
  ExecutionRow,
  InvoiceRow,
  PaymentRow,
  RequestRecord,
  RequestStatus,
} from "../types/domain.js";
import type { Db } from "./schema.js";

export type NewRequest = Omit<ApiRequestRow, "status" | "created_at" | "updated_at">;
type Detail = Record<string, unknown> | string;

/** All writes to the payment tables. Every status change and its event share one transaction. */
export class RequestStore {
  constructor(
    readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  // ---- reads ----------------------------------------------------------------

  getRequest(id: string): ApiRequestRow | undefined {
    return this.db.prepare<[string], ApiRequestRow>("SELECT * FROM api_requests WHERE id = ?").get(id);
  }

  findByIdempotencyKey(ownerHash: string, key: string): ApiRequestRow | undefined {
    return this.db
      .prepare<[string, string], ApiRequestRow>("SELECT * FROM api_requests WHERE owner_hash = ? AND idempotency_key = ?")
      .get(ownerHash, key);
  }

  getRecord(id: string): RequestRecord | undefined {
    const request = this.getRequest(id);
    if (!request) return undefined;
    const one = <T>(table: string) =>
      this.db.prepare<[string], T>(`SELECT * FROM ${table} WHERE request_id = ?`).get(id) ?? null;
    return {
      request,
      invoice: one<InvoiceRow>("invoices"),
      payment: one<PaymentRow>("payments"),
      execution: one<ExecutionRow>("api_executions"),
    };
  }

  listEvents(id: string): EventRow[] {
    return this.db.prepare<[string], EventRow>("SELECT * FROM request_events WHERE request_id = ? ORDER BY id").all(id);
  }

  idsWithStatus(statuses: readonly RequestStatus[]): string[] {
    const marks = statuses.map(() => "?").join(",");
    return this.db
      .prepare<RequestStatus[], { id: string }>(`SELECT id FROM api_requests WHERE status IN (${marks}) ORDER BY created_at`)
      .all(...statuses)
      .map((row) => row.id);
  }

  // ---- writes ---------------------------------------------------------------

  /**
   * Inserts a request, or returns the one that already holds the idempotency key. The unique
   * index decides, so two simultaneous calls with one key can never create two requests.
   */
  createRequest(input: NewRequest): { request: ApiRequestRow; created: boolean } {
    return this.db.transaction(() => {
      if (input.idempotency_key !== null) {
        const existing = this.findByIdempotencyKey(input.owner_hash, input.idempotency_key);
        if (existing) return { request: existing, created: false };
      }
      const now = this.now();
      this.db
        .prepare(
          `INSERT INTO api_requests (id, api_id, status, owner_hash, idempotency_key, payload, payload_hash, amount_shannons, created_at, updated_at)
           VALUES (@id, @api_id, 'CREATED', @owner_hash, @idempotency_key, @payload, @payload_hash, @amount_shannons, @now, @now)`,
        )
        .run({ ...input, now });
      this.addEvent(input.id, "REQUEST_CREATED", { api: input.api_id }, null, "CREATED");
      return { request: this.getRequest(input.id)!, created: true };
    }).immediate();
  }

  addEvent(requestId: string, type: string, detail?: Detail, from: RequestStatus | null = null, to: RequestStatus | null = null) {
    this.db
      .prepare("INSERT INTO request_events (request_id, type, from_status, to_status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(requestId, type, from, to, detail === undefined ? null : JSON.stringify(detail), this.now());
  }

  /**
   * Moves a request to `to` if it is still in one of the `from` states, together with any
   * extra writes. Returns false when another caller moved it first. An illegal move throws.
   */
  transition(id: string, from: readonly RequestStatus[], to: RequestStatus, type: string, detail?: Detail, also?: () => void): boolean {
    for (const status of from) assertTransition(status, to);
    return this.db.transaction(() => {
      const current = this.getRequest(id);
      if (!current || !from.includes(current.status)) return false;
      this.db.prepare("UPDATE api_requests SET status = ?, updated_at = ? WHERE id = ?").run(to, this.now(), id);
      this.addEvent(id, type, detail, current.status, to);
      also?.();
      return true;
    }).immediate();
  }

  attachInvoice(row: InvoiceRow): boolean {
    return this.transition(row.request_id, ["CREATED"], "PAYMENT_REQUIRED", "INVOICE_CREATED", { paymentHash: row.payment_hash }, () => {
      this.db
        .prepare(
          `INSERT INTO invoices (payment_hash, request_id, invoice, amount_shannons, description, node_status, created_at, expires_at)
           VALUES (@payment_hash, @request_id, @invoice, @amount_shannons, @description, @node_status, @created_at, @expires_at)`,
        )
        .run(row);
    });
  }

  /** "Paid" is final: a slower, older answer must not overwrite it. */
  setInvoiceNodeStatus(paymentHash: string, nodeStatus: string) {
    this.db.prepare("UPDATE invoices SET node_status = ? WHERE payment_hash = ? AND node_status <> 'Paid'").run(nodeStatus, paymentHash);
  }

  /** Records that a payment was observed or submitted. A settled payment is never downgraded. */
  markPaymentPending(id: string, paymentHash: string, source: PaymentRow["source"]): boolean {
    return this.transition(id, ["PAYMENT_REQUIRED", "PAYMENT_FAILED"], "PAYMENT_PENDING", "PAYMENT_SUBMITTED", { source }, () => {
      this.db
        .prepare(
          `INSERT INTO payments (payment_hash, request_id, source, status, submitted_at) VALUES (?, ?, ?, 'PENDING', ?)
           ON CONFLICT (payment_hash) DO UPDATE SET status = 'PENDING', source = excluded.source,
             submitted_at = excluded.submitted_at, failure_code = NULL, failure_reason = NULL`,
        )
        .run(paymentHash, id, source, this.now());
    });
  }

  markPaymentFailed(id: string, paymentHash: string, code: string, reason: string): boolean {
    return this.transition(id, ["PAYMENT_PENDING"], "PAYMENT_FAILED", "PAYMENT_FAILED", { code, reason }, () => {
      this.db
        .prepare("UPDATE payments SET status = 'FAILED', failure_code = ?, failure_reason = ? WHERE payment_hash = ?")
        .run(code, reason, paymentHash);
    });
  }

  /** Called only after the merchant node reported the invoice as Paid and every check passed. */
  markPaid(id: string, paymentHash: string, verifiedAmount: bigint): boolean {
    return this.transition(
      id,
      ["PAYMENT_REQUIRED", "PAYMENT_PENDING", "PAYMENT_FAILED"],
      "PAID",
      "PAYMENT_VERIFIED",
      { by: "merchant node", amountShannons: verifiedAmount.toString() },
      () => {
        const now = this.now();
        this.db
          .prepare(
            `INSERT INTO payments (payment_hash, request_id, source, status, settled_at, verified_amount_shannons, verified_at)
             VALUES (@hash, @id, 'external', 'SETTLED', @now, @amount, @now)
             ON CONFLICT (payment_hash) DO UPDATE SET status = 'SETTLED', settled_at = @now,
               verified_amount_shannons = @amount, verified_at = @now, failure_code = NULL, failure_reason = NULL`,
          )
          .run({ hash: paymentHash, id, now, amount: verifiedAmount.toString() });
        this.setInvoiceNodeStatus(paymentHash, "Paid");
      },
    );
  }

  recordPaymentDetails(
    paymentHash: string,
    details: Partial<Pick<PaymentRow, "sends" | "duration_ms" | "fee_shannons" | "route" | "route_basis">>,
  ) {
    const keys = Object.keys(details) as (keyof typeof details)[];
    if (keys.length === 0) return;
    this.db
      .prepare(`UPDATE payments SET ${keys.map((k) => `${k} = @${k}`).join(", ")} WHERE payment_hash = @hash`)
      .run({ ...details, hash: paymentHash });
  }

  /** The atomic claim that makes an execution happen once. Only one caller gets `true`. */
  claimExecution(id: string): boolean {
    return this.transition(id, ["PAID", "EXECUTION_FAILED"], "EXECUTING", "EXECUTION_STARTED", undefined, () => {
      this.db
        .prepare(
          `INSERT INTO api_executions (request_id, status, attempts, started_at) VALUES (?, 'RUNNING', 1, ?)
           ON CONFLICT (request_id) DO UPDATE SET status = 'RUNNING', attempts = attempts + 1, error = NULL,
             started_at = excluded.started_at, finished_at = NULL`,
        )
        .run(id, this.now());
    });
  }

  completeExecution(id: string, result: unknown): boolean {
    return this.transition(id, ["EXECUTING"], "COMPLETED", "EXECUTION_COMPLETED", undefined, () => {
      this.db
        .prepare("UPDATE api_executions SET status = 'SUCCEEDED', result = ?, finished_at = ? WHERE request_id = ?")
        .run(JSON.stringify(result), this.now(), id);
    });
  }

  failExecution(id: string, error: string): boolean {
    return this.transition(id, ["EXECUTING"], "EXECUTION_FAILED", "EXECUTION_FAILED", { error }, () => {
      this.db
        .prepare("UPDATE api_executions SET status = 'FAILED', error = ?, finished_at = ? WHERE request_id = ?")
        .run(error, this.now(), id);
    });
  }
}
