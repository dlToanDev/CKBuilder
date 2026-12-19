// MOCK - not a Fiber node. A scripted fake used only where a real devnet cannot produce
// the situation on demand (for example: the node accepts a payment but the HTTP reply
// is lost). Everything this returns is labelled MOCK by the callers.

import { RpcResponseError, RpcTimeoutError } from "../../shared/rpc.js";
import type { Invoice, Payment, PaymentStatus, SendPaymentInput } from "../../shared/fiber.js";
import type { PayerNode } from "./reliable-payer.js";

export const MOCK_HASH = `0x${"ab".repeat(32)}`;

export function mockInvoice(expiresInSeconds = 600): Invoice {
  return {
    currency: "Fibd",
    amount: "0x3b9aca00",
    data: {
      timestamp: `0x${Date.now().toString(16)}`,
      payment_hash: MOCK_HASH,
      attrs: [{ expiry_time: `0x${expiresInSeconds.toString(16)}` }],
    },
  };
}

type SendBehaviour = "accept" | "timeout-after-accept" | "timeout-before-accept" | "fail";

export class MockNode implements PayerNode {
  sendCalls = 0;
  /** Status sequence returned by getPayment once the payment exists. */
  private statuses: PaymentStatus[] = [];
  private exists = false;

  constructor(private readonly sendBehaviour: SendBehaviour[], statusesAfterSend: PaymentStatus[] = ["Success"]) {
    this.statuses = [...statusesAfterSend];
  }

  async parseInvoice(): Promise<Invoice> {
    return mockInvoice();
  }

  async sendPayment(_input: SendPaymentInput): Promise<Payment> {
    const behaviour = this.sendBehaviour[this.sendCalls++] ?? "accept";
    if (behaviour === "timeout-before-accept") throw new RpcTimeoutError("mock://node", "send_payment", 100);
    if (behaviour === "fail") throw new RpcResponseError("send_payment", -32000, "Send payment error: Failed to build route, PathFind error: no path found");
    this.exists = true;
    if (behaviour === "timeout-after-accept") throw new RpcTimeoutError("mock://node", "send_payment", 100);
    return this.payment("Created");
  }

  async getPayment(): Promise<Payment> {
    if (!this.exists) throw new RpcResponseError("get_payment", -32000, "InvalidParameter: Payment session not found");
    const status = this.statuses.length > 1 ? this.statuses.shift()! : this.statuses[0];
    return this.payment(status);
  }

  private payment(status: PaymentStatus): Payment {
    return { payment_hash: MOCK_HASH, status, created_at: "0x0", last_updated_at: "0x0", failed_error: null, fee: "0xf4240" };
  }
}
