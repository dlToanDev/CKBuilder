import type { NetworkStatus } from "../../../src/fiber/network-status";
import type { ErrorCode } from "../../../src/gateway/error-codes";
import type { eventView, PaymentView, receiptView } from "../../../src/payments/views";
import type { ActivityRange, listTransactions, readActivity, readStats } from "../../../src/services/dashboard";
import type { ApiId, RequestStatus } from "../../../src/types/domain";

export type { ActivityRange, ApiId, NetworkStatus, PaymentView, RequestStatus };
export type Stats = ReturnType<typeof readStats>;
export type Activity = ReturnType<typeof readActivity>;
export type TransactionPage = ReturnType<typeof listTransactions>;
export type TransactionDetails = PaymentView & { events: ReturnType<typeof eventView>[] };
export type Receipt = ReturnType<typeof receiptView>;

export interface CatalogApi {
  id: ApiId;
  name: string;
  description: string;
  category: string;
  method: "POST";
  path: string;
  priceCkb: string;
  priceShannons: string;
  sample: Record<string, unknown>;
}

export interface Settings {
  version: string;
  environment: string;
  network: string;
  gateway: {
    address: string;
    invoiceExpirySeconds: number;
    paymentWaitMs: number;
    rpcTimeoutMs: number;
    rateLimitPerMinute: { api: number; demoPay: number };
  };
  demoPayer: { enabled: boolean; blockedBy: string | null };
  database: { ok: boolean; engine: string; journalMode: string | null };
  prices: { id: ApiId; name: string; priceCkb: string; priceShannons: string }[];
}

export interface Quote {
  error: "PAYMENT_REQUIRED";
  requestId: string;
  api: ApiId;
  status: RequestStatus;
  amountCkb: string;
  amountShannons: string;
  invoice: string;
  paymentHash: string;
  expiresAt: string;
}

export interface ApiResult {
  requestId: string;
  status: RequestStatus;
  replayed: boolean;
  result: unknown;
  receipt: Receipt;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "OFFLINE",
    message: string,
    readonly body: unknown = null,
  ) {
    super(message);
  }
}

/** One key per browser. It proves to the gateway that a request belongs to this client. */
function clientKey(): string {
  const saved = localStorage.getItem("fiber-api-pay.client-key");
  if (saved) return saved;
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const key = `ck_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
  localStorage.setItem("fiber-api-pay.client-key", key);
  return key;
}

async function request(path: string, init?: RequestInit): Promise<{ status: number; body: unknown }> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, "OFFLINE", "The gateway is not answering. Is it still running?");
  }
  const body: unknown = await res.json().catch(() => null);
  return { status: res.status, body };
}

function fail(status: number, body: unknown): never {
  const error = (body ?? {}) as { error?: ErrorCode; message?: string };
  throw new ApiError(status, error.error ?? "INTERNAL_ERROR", error.message ?? `HTTP ${status}`, body);
}

export async function getJson<T>(path: string): Promise<T> {
  const { status, body } = await request(path, { headers: { "X-Client-Key": clientKey() } });
  // An unavailable network is reported with 503 and a complete status body worth showing.
  const isNetworkReport = body !== null && typeof body === "object" && "nodes" in body;
  if (status >= 400 && !isNetworkReport) fail(status, body);
  return body as T;
}

async function post(path: string, body: string, headers: Record<string, string> = {}) {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json", "X-Client-Key": clientKey(), ...headers },
    body,
  });
}

export type CallReply = { status: 402; quote: Quote } | { status: 200; paid: ApiResult };

/** Sends a paid API call. With `requestId` it collects the result of an earlier request. */
export async function callApi(path: string, body: string, requestId?: string): Promise<CallReply> {
  const reply = await post(path, body, requestId ? { "X-Request-Id": requestId } : {});
  if (reply.status === 402) {
    // The key is a credential, so it is dropped before the page displays the response.
    const quote = { ...(reply.body as Quote & { clientKey?: string }) };
    delete quote.clientKey;
    return { status: 402, quote };
  }
  if (reply.status !== 200) fail(reply.status, reply.body);
  return { status: 200, paid: reply.body as ApiResult };
}

export async function payWithToan1(requestId: string): Promise<{ outcome: string; payment: PaymentView }> {
  const { status, body } = await post("/api/demo/pay", JSON.stringify({ requestId }));
  if (status !== 200) fail(status, body);
  return body as { outcome: string; payment: PaymentView };
}
