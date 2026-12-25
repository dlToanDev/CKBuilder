import { shannonsToCkb } from "../fiber/week06.js";
import type { EventRow, RequestRecord } from "../types/domain.js";
import { PAID_STATUSES } from "./state-machine.js";

const iso = (ms: number | null | undefined) => (ms == null ? null : new Date(ms).toISOString());
const amount = (shannons: string | null | undefined) => (shannons == null ? null : shannonsToCkb(BigInt(shannons)));

/** Payment state of one request. Never contains the API result, the payload or a client key. */
export function paymentView({ request, invoice, payment, execution }: RequestRecord) {
  return {
    requestId: request.id,
    api: request.api_id,
    status: request.status,
    paid: PAID_STATUSES.includes(request.status),
    amountCkb: amount(request.amount_shannons)!,
    amountShannons: request.amount_shannons,
    payloadHash: request.payload_hash,
    createdAt: iso(request.created_at)!,
    updatedAt: iso(request.updated_at)!,
    invoice: invoice && {
      invoice: invoice.invoice,
      paymentHash: invoice.payment_hash,
      nodeStatus: invoice.node_status,
      description: invoice.description,
      createdAt: iso(invoice.created_at)!,
      expiresAt: iso(invoice.expires_at)!,
    },
    payment: payment && {
      status: payment.status,
      source: payment.source,
      sends: payment.sends,
      submittedAt: iso(payment.submitted_at),
      settledAt: iso(payment.settled_at),
      durationMs: payment.duration_ms,
      feeCkb: amount(payment.fee_shannons),
      feeShannons: payment.fee_shannons,
      route: payment.route ? (JSON.parse(payment.route) as string[]) : null,
      routeBasis: payment.route_basis,
      failureCode: payment.failure_code,
      failureReason: payment.failure_reason,
    },
    merchantVerification: payment?.verified_at
      ? {
          verified: true,
          verifiedAt: iso(payment.verified_at)!,
          amountCkb: amount(payment.verified_amount_shannons)!,
          amountMatches: payment.verified_amount_shannons === request.amount_shannons,
        }
      : { verified: false, verifiedAt: null, amountCkb: null, amountMatches: null },
    execution: execution && {
      status: execution.status,
      attempts: execution.attempts,
      error: execution.error,
      startedAt: iso(execution.started_at)!,
      finishedAt: iso(execution.finished_at),
    },
  };
}

export type PaymentView = ReturnType<typeof paymentView>;

export function receiptView(record: RequestRecord) {
  const view = paymentView(record);
  return {
    requestId: view.requestId,
    api: view.api,
    paymentHash: view.invoice?.paymentHash ?? null,
    amountCkb: view.amountCkb,
    amountShannons: view.amountShannons,
    feeCkb: view.payment?.feeCkb ?? null,
    durationMs: view.payment?.durationMs ?? null,
    route: view.payment?.route ?? null,
    routeBasis: view.payment?.routeBasis ?? null,
    payloadHash: view.payloadHash,
    verifiedBy: "merchant node (Toan3)",
    verifiedAt: view.merchantVerification.verifiedAt,
    network: "Fiber local Devnet",
  };
}

export const eventView = (event: EventRow) => ({
  type: event.type,
  from: event.from_status,
  to: event.to_status,
  detail: event.detail ? (JSON.parse(event.detail) as unknown) : null,
  at: iso(event.created_at)!,
});
