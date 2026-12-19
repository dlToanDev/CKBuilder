// A tiny JSON-file order store. Good enough for one local process; writes go to a temp
// file first and are renamed into place so a crash never leaves half-written JSON.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type OrderStatus = "CREATED" | "AWAITING_PAYMENT" | "PAID" | "EXPIRED" | "CANCELLED";

export interface Order {
  id: string;
  productId: string;
  productName: string;
  /** Price in shannons as a decimal string (JSON has no BigInt). */
  amount: string;
  status: OrderStatus;
  paymentHash?: string;
  invoice?: string;
  invoiceExpiresAt?: string;
  /** Hashes of earlier invoices for this order that expired unpaid. */
  expiredPaymentHashes: string[];
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
}

export class OrderStore {
  private orders = new Map<string, Order>();

  constructor(private readonly file: string) {
    if (existsSync(file)) {
      for (const order of JSON.parse(readFileSync(file, "utf8")) as Order[]) this.orders.set(order.id, order);
    }
  }

  get(id: string): Order | undefined {
    const order = this.orders.get(id);
    return order ? { ...order } : undefined;
  }

  findByPaymentHash(paymentHash: string): Order | undefined {
    for (const order of this.orders.values()) {
      if (order.paymentHash === paymentHash || order.expiredPaymentHashes.includes(paymentHash)) return { ...order };
    }
    return undefined;
  }

  list(): Order[] {
    return [...this.orders.values()].map((o) => ({ ...o }));
  }

  save(order: Order): void {
    this.orders.set(order.id, { ...order });
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.list(), null, 2));
    renameSync(tmp, this.file);
  }
}
