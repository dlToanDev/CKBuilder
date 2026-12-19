// Lesson 05: orders paid with Fiber invoices.
//
// CREATED -> AWAITING_PAYMENT -> PAID
//                  |
//                  +-> EXPIRED  (invoice expired unpaid; a new invoice can be requested)
//
// The merchant node is the only source of truth. An order becomes PAID only when the
// merchant's own node reports the invoice as Paid for the right amount - never because
// a client says so.

import { randomUUID } from "node:crypto";
import { formatCkb, fromHex } from "../../shared/amounts.js";
import { invoiceExpiresAt, type FiberClient } from "../../shared/fiber.js";
import type { Order, OrderStore } from "./order-store.js";

export interface Product {
  id: string;
  name: string;
  price: bigint; // shannons
}

export const PRODUCTS: Product[] = [{ id: "dev-event-ticket", name: "Developer Event Ticket", price: 10n * 100_000_000n }];

export class OrderError extends Error {
  constructor(readonly code: "NOT_FOUND" | "BAD_STATE" | "UNKNOWN_PRODUCT" | "AMOUNT_MISMATCH", message: string) {
    super(message);
    this.name = "OrderError";
  }
}

export interface VerifyResult {
  order: Order;
  /** True only on the call that moved the order to a new status. */
  changed: boolean;
  invoiceStatus: string;
}

export class OrderService {
  constructor(
    private readonly store: OrderStore,
    private readonly merchant: FiberClient,
    private readonly invoiceExpirySeconds = 900n,
  ) {}

  createOrder(productId: string): Order {
    const product = PRODUCTS.find((p) => p.id === productId);
    if (!product) throw new OrderError("UNKNOWN_PRODUCT", `Unknown product: ${productId}`);
    const now = new Date().toISOString();
    // The price comes from the server-side catalog, never from the client.
    const order: Order = {
      id: `ord_${randomUUID().slice(0, 8)}`,
      productId: product.id,
      productName: product.name,
      amount: product.price.toString(),
      status: "CREATED",
      expiredPaymentHashes: [],
      createdAt: now,
      updatedAt: now,
    };
    this.store.save(order);
    return order;
  }

  getOrder(id: string): Order {
    const order = this.store.get(id);
    if (!order) throw new OrderError("NOT_FOUND", `Order ${id} not found`);
    return order;
  }

  listOrders(): Order[] {
    return this.store.list();
  }

  /** Creates (or returns the still-valid) invoice for an order. */
  async requestPayment(id: string, expirySeconds = this.invoiceExpirySeconds): Promise<Order> {
    let order = this.getOrder(id);
    if (order.status === "AWAITING_PAYMENT") {
      // Never replace an invoice without asking the node first: it may have been paid
      // just before it expired. Only an invoice the node calls Expired is replaced.
      const check = await this.verifyPayment(id);
      order = check.order;
      if (order.status === "AWAITING_PAYMENT") return order;
    }
    if (order.status === "PAID") throw new OrderError("BAD_STATE", `Order ${id} is already paid`);
    if (order.status === "CANCELLED") throw new OrderError("BAD_STATE", `Order ${id} is cancelled`);

    const result = await this.merchant.newInvoice({
      amount: BigInt(order.amount),
      description: `${order.id}: ${order.productName}`,
      expirySeconds,
    });
    const expiresAt = invoiceExpiresAt(result.invoice);
    if (order.paymentHash) order.expiredPaymentHashes.push(order.paymentHash);
    order.paymentHash = result.invoice.data.payment_hash;
    order.invoice = result.invoice_address;
    order.invoiceExpiresAt = expiresAt ? new Date(expiresAt).toISOString() : undefined;
    order.status = "AWAITING_PAYMENT";
    order.updatedAt = new Date().toISOString();
    this.store.save(order);
    return order;
  }

  /** Asks the merchant node about the order's invoice and updates the order. Safe to call repeatedly. */
  async verifyPayment(id: string): Promise<VerifyResult> {
    const order = this.getOrder(id);
    if (!order.paymentHash) return { order, changed: false, invoiceStatus: "no invoice yet" };

    const { status, invoice } = await this.merchant.getInvoice(order.paymentHash);
    if (order.status !== "AWAITING_PAYMENT") return { order, changed: false, invoiceStatus: status };

    if (status === "Paid") {
      const paid = fromHex(invoice.amount);
      if (paid !== BigInt(order.amount)) {
        throw new OrderError("AMOUNT_MISMATCH", `Invoice amount ${formatCkb(paid)} does not match order ${formatCkb(BigInt(order.amount))}`);
      }
      return this.transition(order, "PAID", status);
    }
    if (status === "Expired") return this.transition(order, "EXPIRED", status);
    if (status === "Cancelled") return this.transition(order, "CANCELLED", status);
    return { order, changed: false, invoiceStatus: status }; // Open or Received: keep waiting
  }

  private transition(order: Order, next: Order["status"], invoiceStatus: string): VerifyResult {
    // Re-read before writing: if another request already moved this order, do nothing.
    const current = this.getOrder(order.id);
    if (current.status !== "AWAITING_PAYMENT" || current.paymentHash !== order.paymentHash) {
      return { order: current, changed: false, invoiceStatus };
    }
    current.status = next;
    current.updatedAt = new Date().toISOString();
    if (next === "PAID") current.paidAt = current.updatedAt;
    this.store.save(current);
    return { order: current, changed: true, invoiceStatus };
  }
}
