// DEVNET ONLY. Pays a request's invoice from Toan1's node, so the flow can be tried without
// a wallet. Paying does not unlock anything: the merchant node is asked afterwards.

import type { RequestStore } from "../database/request-store.js";
import {
  decodeInvoice,
  ReliablePayer,
  RpcConnectionError,
  RpcTimeoutError,
  sleep,
  type FailureKind,
  type PayerNode,
} from "../fiber/week06.js";
import { classifyError, GatewayError, type ErrorCode } from "../gateway/errors.js";
import type { RequestRecord } from "../types/domain.js";
import type { PaymentService } from "./payment-service.js";
import { AWAITING_STATUSES, PAID_STATUSES } from "./state-machine.js";

const FAILURE_CODES: Record<FailureKind, ErrorCode> = {
  INVALID_INVOICE: "FIBER_REJECTED",
  INVOICE_EXPIRED: "INVOICE_EXPIRED",
  INSUFFICIENT_LIQUIDITY: "INSUFFICIENT_LIQUIDITY",
  NO_ROUTE: "NO_ROUTE",
  PAYMENT_FAILED: "PAYMENT_FAILED",
  RPC_UNAVAILABLE: "FIBER_UNAVAILABLE",
};

export interface DemoPayResult {
  outcome: "PAID" | "ALREADY_PAID" | "PENDING";
  sends: number;
  record: RequestRecord;
}

export class DemoPayer {
  private readonly payer: ReliablePayer;
  private readonly running = new Map<string, Promise<DemoPayResult>>();

  constructor(
    private readonly node: PayerNode,
    private readonly payments: PaymentService,
    private readonly store: RequestStore,
    private readonly waitMs: number,
    private readonly pollMs = 100,
  ) {
    this.payer = new ReliablePayer(node, { settleWaitMs: waitMs, pollMs, retryDelayMs: 500 });
  }

  /** Two simultaneous clicks on "Pay" share one run. */
  pay(id: string): Promise<DemoPayResult> {
    let run = this.running.get(id);
    if (!run) {
      run = this.run(id).finally(() => this.running.delete(id));
      this.running.set(id, run);
    }
    return run;
  }

  private async run(id: string): Promise<DemoPayResult> {
    // The merchant may already have the money, for example after a lost response.
    const before = await this.payments.verify(id);
    if (PAID_STATUSES.includes(before.request.status)) return { outcome: "ALREADY_PAID", sends: 0, record: before };
    if (before.request.status === "EXPIRED") throw new GatewayError("INVOICE_EXPIRED", "The invoice has expired", { requestId: id });
    if (!before.invoice || !AWAITING_STATUSES.includes(before.request.status)) {
      throw new GatewayError("INVALID_STATE", `Nothing to pay while the request is ${before.request.status}`, { requestId: id });
    }

    // Read the amount from the invoice itself before spending anything.
    const { payment_hash: paymentHash, invoice } = before.invoice;
    const decoded = await decodeInvoice(this.node, invoice);
    if (decoded.amount !== BigInt(before.request.amount_shannons) || decoded.paymentHash !== paymentHash) {
      throw new GatewayError("AMOUNT_MISMATCH", "The invoice does not match the request, so it was not paid", { requestId: id });
    }

    this.store.markPaymentPending(id, paymentHash, "demo-payer");
    let finished = false;
    const payment = this.payer.payInvoice(invoice).finally(() => (finished = true));
    // Watch the merchant while the payer works, so the settlement time is close to the truth.
    const watching = this.watchMerchant(id, () => finished);
    const report = await payment.finally(() => watching);
    this.store.recordPaymentDetails(paymentHash, { sends: (before.payment?.sends ?? 0) + report.sends });

    const { result } = report;
    if (result.outcome === "FAILED" && (await this.definitelyFailed(paymentHash, report.sends))) {
      this.store.markPaymentFailed(id, paymentHash, result.kind, result.reason);
      const record = this.payments.require(id);
      if (PAID_STATUSES.includes(record.request.status)) return { outcome: "PAID", sends: report.sends, record };
      throw new GatewayError(FAILURE_CODES[result.kind], result.reason, { requestId: id });
    }

    const record = await this.payments.verify(id);
    const paid = PAID_STATUSES.includes(record.request.status);
    // Unknown or in flight: stay PAYMENT_PENDING. The next call checks before it sends.
    return { outcome: !paid ? "PENDING" : report.sends ? "PAID" : "ALREADY_PAID", sends: report.sends, record };
  }

  private async watchMerchant(id: string, payerFinished: () => boolean) {
    const deadline = Date.now() + this.waitMs;
    for (;;) {
      const wasFinished = payerFinished();
      try {
        const { request } = await this.payments.verify(id);
        if (!AWAITING_STATUSES.includes(request.status)) return;
      } catch (error) {
        // An unreachable merchant is retried; a refused payment is reported by the final verify().
        if (!["FIBER_TIMEOUT", "FIBER_UNAVAILABLE"].includes(classifyError(error).code)) return;
      }
      if (wasFinished || Date.now() > deadline) return;
      await sleep(this.pollMs);
    }
  }

  /** After a lost reply "failed" may be wrong. It only counts when the payer node confirms it. */
  private async definitelyFailed(paymentHash: string, sends: number): Promise<boolean> {
    if (sends === 0) return true;
    try {
      return (await this.node.getPayment(paymentHash)).status === "Failed";
    } catch (error) {
      if (error instanceof RpcTimeoutError || error instanceof RpcConnectionError) return false;
      // The node answered and has no such payment, so nothing was accepted.
      return true;
    }
  }
}

