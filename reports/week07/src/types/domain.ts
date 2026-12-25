export const API_IDS = ["text-analytics", "json-formatter", "sha256-hash", "unit-converter"] as const;
export type ApiId = (typeof API_IDS)[number];

export const REQUEST_STATUSES = [
  "CREATED",
  "PAYMENT_REQUIRED",
  "PAYMENT_PENDING",
  "PAID",
  "EXECUTING",
  "COMPLETED",
  "EXPIRED",
  "PAYMENT_FAILED",
  "EXECUTION_FAILED",
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export interface ApiRequestRow {
  id: string;
  api_id: ApiId;
  status: RequestStatus;
  owner_hash: string;
  idempotency_key: string | null;
  payload: string;
  payload_hash: string;
  amount_shannons: string;
  created_at: number;
  updated_at: number;
}

export interface InvoiceRow {
  payment_hash: string;
  request_id: string;
  invoice: string;
  amount_shannons: string;
  description: string;
  node_status: string;
  created_at: number;
  expires_at: number;
}

export interface PaymentRow {
  payment_hash: string;
  request_id: string;
  source: "demo-payer" | "external";
  status: "PENDING" | "SETTLED" | "FAILED";
  sends: number;
  submitted_at: number | null;
  settled_at: number | null;
  duration_ms: number | null;
  fee_shannons: string | null;
  route: string | null;
  route_basis: string | null;
  verified_amount_shannons: string | null;
  verified_at: number | null;
  failure_code: string | null;
  failure_reason: string | null;
}

export interface ExecutionRow {
  request_id: string;
  status: "RUNNING" | "SUCCEEDED" | "FAILED";
  attempts: number;
  result: string | null;
  error: string | null;
  started_at: number;
  finished_at: number | null;
}

export interface EventRow {
  id: number;
  request_id: string;
  type: string;
  from_status: RequestStatus | null;
  to_status: RequestStatus | null;
  detail: string | null;
  created_at: number;
}

export interface RequestRecord {
  request: ApiRequestRow;
  invoice: InvoiceRow | null;
  payment: PaymentRow | null;
  execution: ExecutionRow | null;
}
