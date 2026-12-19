// Lesson 04: paying an invoice without ever paying it twice.
//
// The one rule: before (re)sending, ask the node what it already knows about this
// payment hash. A timeout on send_payment does NOT mean the payment failed - the node
// may have accepted it and be forwarding it right now. So after any unclear outcome we
// check get_payment first, and only send again when the node says "not found" or "Failed".

import { fromHex } from "../../shared/amounts.js";
import { FINAL_PAYMENT_STATUSES, sleep, type FiberClient, type Payment } from "../../shared/fiber.js";
import { RpcConnectionError, RpcTimeoutError } from "../../shared/rpc.js";
import { decodeInvoice, PaymentServiceError } from "../../02_payment_service/src/payment-service.js";

/** The node methods this module needs. A real FiberClient fits; tests pass a mock. */
export type PayerNode = Pick<FiberClient, "parseInvoice" | "sendPayment" | "getPayment">;

export type FailureKind =
  | "INVALID_INVOICE"
  | "INVOICE_EXPIRED"
  | "INSUFFICIENT_LIQUIDITY"
  | "NO_ROUTE"
  | "PAYMENT_FAILED"
  | "RPC_UNAVAILABLE";

export type PayResult =
  | { outcome: "PAID"; paymentHash: string; fee: bigint }
  | { outcome: "ALREADY_PAID"; paymentHash: string; fee: bigint }
  | { outcome: "PENDING"; paymentHash: string; status: string }
  | { outcome: "FAILED"; paymentHash?: string; kind: FailureKind; reason: string };

export interface PayReport {
  result: PayResult;
  attempts: number; // loop iterations used
  sends: number; // how many times send_payment was actually called
  log: string[];
}

export interface ReliablePayerOptions {
  maxAttempts?: number;
  retryDelayMs?: number;
  /** How long to wait for Success/Failed after the node accepted the payment. */
  settleWaitMs?: number;
  pollMs?: number;
}

const isNetworkError = (e: unknown) => e instanceof RpcTimeoutError || e instanceof RpcConnectionError;

export function classifyFailure(message: string): FailureKind {
  if (/insufficient balance/i.test(message)) return "INSUFFICIENT_LIQUIDITY";
  if (/no path found/i.test(message)) return "NO_ROUTE";
  if (/expired/i.test(message)) return "INVOICE_EXPIRED";
  return "PAYMENT_FAILED";
}

/** Failures worth another send. Liquidity/route problems need a fix first, not a retry. */
function isRetryable(kind: FailureKind) {
  return kind === "PAYMENT_FAILED";
}

export class ReliablePayer {
  private readonly maxAttempts: number;
  private readonly retryDelayMs: number;
  private readonly settleWaitMs: number;
  private readonly pollMs: number;
  /** Payments being processed right now in this process, by payment hash. */
  private readonly running = new Map<string, Promise<PayReport>>();

  constructor(private readonly node: PayerNode, options: ReliablePayerOptions = {}) {
    this.maxAttempts = options.maxAttempts ?? 3;
    this.retryDelayMs = options.retryDelayMs ?? 1000;
    this.settleWaitMs = options.settleWaitMs ?? 30_000;
    this.pollMs = options.pollMs ?? 500;
  }

  async payInvoice(invoiceAddress: string): Promise<PayReport> {
    let paymentHash: string;
    let decodeAttempts = 0;
    for (;;) {
      decodeAttempts++;
      try {
        paymentHash = (await decodeInvoice(this.node, invoiceAddress)).paymentHash;
        break;
      } catch (error) {
        // The node could not be reached: same retry policy as payments. Nothing was sent.
        const unreachable = error instanceof PaymentServiceError && error.code.startsWith("RPC_");
        if (!unreachable || decodeAttempts >= this.maxAttempts) return this.decodeFailure(error, decodeAttempts);
        await sleep(this.retryDelayMs);
      }
    }
    // Two callers paying the same invoice at once share one run instead of racing.
    const existing = this.running.get(paymentHash);
    if (existing) return existing;
    const run = this.run(invoiceAddress.trim(), paymentHash).finally(() => this.running.delete(paymentHash));
    this.running.set(paymentHash, run);
    return run;
  }

  private decodeFailure(error: unknown, attempts: number): PayReport {
    const service = error instanceof PaymentServiceError ? error : undefined;
    const kind: FailureKind =
      service?.code === "INVOICE_EXPIRED" ? "INVOICE_EXPIRED"
      : service?.code === "INVALID_INVOICE" ? "INVALID_INVOICE"
      : "RPC_UNAVAILABLE";
    const reason = (error as Error).message;
    return { result: { outcome: "FAILED", kind, reason }, attempts, sends: 0, log: [`decode: ${kind} (${reason})`] };
  }

  private async run(invoice: string, paymentHash: string): Promise<PayReport> {
    const log: string[] = [];
    let sends = 0;
    let lastReason = "";
    const done = (result: PayResult, attempt: number) => ({ result, attempts: attempt, sends, log });

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      if (attempt > 1) await sleep(this.retryDelayMs);

      // 1. What does the node already know about this payment hash?
      let known: Payment | undefined;
      try {
        known = await this.node.getPayment(paymentHash);
        log.push(`#${attempt} status check: ${known.status}`);
      } catch (error) {
        if (isNetworkError(error)) {
          lastReason = (error as Error).message;
          log.push(`#${attempt} status check: ${(error as Error).name}, state unknown -> not sending`);
          continue;
        }
        // "Payment session not found": the node has never seen it, so sending is safe.
        log.push(`#${attempt} status check: not found on node`);
      }

      if (known && known.status !== "Failed") {
        const final = known.status === "Success" ? known : await this.waitForFinal(paymentHash);
        if (final.status === "Success") {
          return done({ outcome: sends ? "PAID" : "ALREADY_PAID", paymentHash, fee: fromHex(final.fee) }, attempt);
        }
        if (final.status !== "Failed") {
          log.push(`   still ${final.status} after ${this.settleWaitMs} ms -> not sending again`);
          return done({ outcome: "PENDING", paymentHash, status: final.status }, attempt);
        }
      }
      // Here the node has no record, or its last attempt Failed: sending is safe.

      // 2. Send, then wait for the node to report a final status.
      try {
        sends++;
        const sent = await this.node.sendPayment({ invoice });
        log.push(`#${attempt} send_payment accepted (${sent.status})`);
      } catch (error) {
        lastReason = (error as Error).message;
        if (isNetworkError(error)) {
          // The node may or may not have accepted it. The next attempt checks first.
          log.push(`#${attempt} send_payment: ${(error as Error).name} -> outcome unknown, check before retry`);
          continue;
        }
        if (/already exists/i.test(lastReason)) {
          log.push(`#${attempt} send_payment: node already has this payment -> check status`);
          continue;
        }
        const kind = classifyFailure(lastReason);
        log.push(`#${attempt} send_payment rejected: ${kind}`);
        if (isRetryable(kind)) continue;
        return done({ outcome: "FAILED", paymentHash, kind, reason: lastReason }, attempt);
      }

      const final = await this.waitForFinal(paymentHash);
      if (final.status === "Success") return done({ outcome: "PAID", paymentHash, fee: fromHex(final.fee) }, attempt);
      if (final.status !== "Failed") {
        log.push(`   still ${final.status} after ${this.settleWaitMs} ms -> not sending again`);
        return done({ outcome: "PENDING", paymentHash, status: final.status }, attempt);
      }
      lastReason = final.failed_error ?? "Failed";
      const kind = classifyFailure(lastReason);
      log.push(`   Failed: ${kind}`);
      if (!isRetryable(kind)) return done({ outcome: "FAILED", paymentHash, kind, reason: lastReason }, attempt);
    }

    log.push(`gave up after ${this.maxAttempts} attempts`);
    const kind: FailureKind = sends === 0 ? "RPC_UNAVAILABLE" : "PAYMENT_FAILED";
    return done({ outcome: "FAILED", paymentHash, kind, reason: lastReason }, this.maxAttempts);
  }

  /** Polls until Success/Failed. Network errors while polling leave the status "Unknown". */
  private async waitForFinal(paymentHash: string): Promise<{ status: string; fee: string; failed_error: string | null }> {
    const deadline = Date.now() + this.settleWaitMs;
    let last = { status: "Unknown", fee: "0x0", failed_error: null as string | null };
    for (;;) {
      try {
        last = await this.node.getPayment(paymentHash);
      } catch (error) {
        if (!isNetworkError(error)) throw error;
      }
      if ((FINAL_PAYMENT_STATUSES as string[]).includes(last.status) || Date.now() >= deadline) return last;
      await sleep(this.pollMs);
    }
  }
}
