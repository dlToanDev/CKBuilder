// A small machine-to-machine client: call an API, pay the 402, get the result. A program
// needs nothing else, no account and no browser. It pays from its OWN Fiber node.

import { randomBytes, randomUUID } from "node:crypto";
import { decodeInvoice, ReliablePayer, type FiberClient } from "../fiber/week06.js";

export interface Quote {
  requestId: string;
  clientKey: string;
  api: string;
  amountCkb: string;
  amountShannons: string;
  invoice: string;
  paymentHash: string;
  expiresAt: string;
}

export interface Receipt {
  requestId: string;
  paymentHash: string;
  amountCkb: string;
  feeCkb: string | null;
  durationMs: number | null;
  route: string[] | null;
  routeBasis: string | null;
  verifiedBy: string;
  verifiedAt: string;
}

export interface PaidResult {
  requestId: string;
  status: string;
  replayed: boolean;
  result: unknown;
  receipt: Receipt;
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(`${status} ${code}: ${message}`);
  }
}

export interface ClientOptions {
  baseUrl: string;
  payer: FiberClient;
  /** The client refuses to pay more than this for one request. */
  maxShannons: bigint;
  clientKey?: string;
  onStep?: (step: string, detail: string) => void;
}

export class FiberApiPayClient {
  readonly clientKey: string;
  private readonly payer: ReliablePayer;

  constructor(private readonly options: ClientOptions) {
    this.clientKey = options.clientKey ?? `ck_${randomBytes(24).toString("base64url")}`;
    this.payer = new ReliablePayer(options.payer, { pollMs: 50, settleWaitMs: 30_000 });
  }

  /** Sends the request once. Returns a quote for a 402 and the result for a 200. */
  async send(path: string, body: unknown, headers: Record<string, string> = {}): Promise<{ quote: Quote } | { paid: PaidResult }> {
    const res = await fetch(this.options.baseUrl + path, {
      method: "POST",
      headers: { "content-type": "application/json", "X-Client-Key": this.clientKey, ...headers },
      body: JSON.stringify(body),
    });
    const reply = await res.json();
    if (res.status === 402) return { quote: reply as Quote };
    if (res.ok) return { paid: reply as PaidResult };
    throw new ApiError(res.status, reply.error, reply.message);
  }

  /** Checks the invoice against the quote and the spending limit, then pays it. */
  async pay(quote: Quote): Promise<{ sends: number }> {
    const decoded = await decodeInvoice(this.options.payer, quote.invoice);
    if (decoded.amount !== BigInt(quote.amountShannons) || decoded.paymentHash !== quote.paymentHash) {
      throw new Error("The invoice does not match the quoted price. Not paying.");
    }
    if (decoded.amount > this.options.maxShannons) {
      throw new Error(`The price is ${decoded.amount} shannons, above the limit of ${this.options.maxShannons}. Not paying.`);
    }
    const { result, sends } = await this.payer.payInvoice(quote.invoice);
    if (result.outcome === "FAILED") throw new Error(`Payment failed (${result.kind}): ${result.reason}`);
    if (result.outcome === "PENDING") throw new Error("The payment is still in flight. Ask again later with the same request ID; do not pay again.");
    return { sends };
  }

  /** The whole flow. The idempotency key makes it safe to repeat after a network error. */
  async call(path: string, body: unknown, idempotencyKey: string = randomUUID()): Promise<PaidResult> {
    const step = this.options.onStep ?? (() => {});
    step("REQUEST", `POST ${path}`);
    const first = await this.send(path, body, { "Idempotency-Key": idempotencyKey });
    if ("paid" in first) return first.paid;
    step("402", `price ${first.quote.amountCkb} CKB, request ${first.quote.requestId}`);
    const { sends } = await this.pay(first.quote);
    step("PAID", `payment ${first.quote.paymentHash.slice(0, 18)}…, ${sends} send`);
    // The payer reports success a moment after the merchant has settled, so one retry is
    // normally enough. The loop covers a merchant node that is slow to answer.
    for (let attempt = 0; attempt < 20; attempt++) {
      const reply = await this.send(path, body, { "X-Request-Id": first.quote.requestId, "X-Payment-Hash": first.quote.paymentHash });
      if ("paid" in reply) {
        step("RESULT", "merchant verified the payment, result received");
        return reply.paid;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("Paid, but the merchant has not confirmed yet. Retry with the same request ID.");
  }
}
