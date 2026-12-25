import { GatewayError } from "../gateway/errors.js";
import type { RequestStatus } from "../types/domain.js";

// Normal path: CREATED -> PAYMENT_REQUIRED -> PAYMENT_PENDING -> PAID -> EXECUTING -> COMPLETED
//
// PAYMENT_REQUIRED -> PAID is also legal: when the client pays from its own node, the
// gateway may see the invoice as Paid without ever having seen the payment in flight.
// PAYMENT_FAILED is not final, because an unexpired invoice can still be paid.
const NEXT: Record<RequestStatus, readonly RequestStatus[]> = {
  CREATED: ["PAYMENT_REQUIRED", "EXPIRED"],
  PAYMENT_REQUIRED: ["PAYMENT_PENDING", "PAID", "EXPIRED"],
  PAYMENT_PENDING: ["PAID", "PAYMENT_FAILED", "EXPIRED"],
  PAYMENT_FAILED: ["PAYMENT_PENDING", "PAID", "EXPIRED"],
  PAID: ["EXECUTING"],
  EXECUTING: ["COMPLETED", "EXECUTION_FAILED"],
  EXECUTION_FAILED: ["EXECUTING"],
  COMPLETED: [],
  EXPIRED: [],
};

export function canTransition(from: RequestStatus, to: RequestStatus): boolean {
  return NEXT[from].includes(to);
}

export function assertTransition(from: RequestStatus, to: RequestStatus): void {
  if (!canTransition(from, to)) {
    throw new GatewayError("INVALID_STATE", `A request cannot go from ${from} to ${to}`, { from, to });
  }
}

/** The merchant has confirmed the payment in all of these states. */
export const PAID_STATUSES: readonly RequestStatus[] = ["PAID", "EXECUTING", "COMPLETED", "EXECUTION_FAILED"];
/** An invoice exists and its outcome is still open. */
export const AWAITING_STATUSES: readonly RequestStatus[] = ["PAYMENT_REQUIRED", "PAYMENT_PENDING", "PAYMENT_FAILED"];
