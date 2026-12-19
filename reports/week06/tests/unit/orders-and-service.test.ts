// MOCK TESTS: the merchant "node" here is an in-memory fake that only answers
// new_invoice / get_invoice. Real Fiber behaviour is covered by tests/devnet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FiberClient, InvoiceStatus } from "../../shared/fiber.js";
import { OrderStore } from "../../05_order_payment/src/order-store.js";
import { OrderService } from "../../05_order_payment/src/order-service.js";
import { decodeInvoice, parseAmount } from "../../02_payment_service/src/payment-service.js";

function fakeMerchant() {
  const invoices = new Map<string, { status: InvoiceStatus; amount: bigint }>();
  let counter = 0;
  const node = {
    async newInvoice({ amount }: { amount: bigint }) {
      const hash = `0x${(++counter).toString(16).padStart(64, "0")}`;
      invoices.set(hash, { status: "Open", amount });
      return {
        invoice_address: `fibd_mock_${counter}`,
        invoice: { currency: "Fibd", amount: `0x${amount.toString(16)}`, data: { timestamp: `0x${Date.now().toString(16)}`, payment_hash: hash, attrs: [{ expiry_time: "0x384" }] } },
      };
    },
    async getInvoice(hash: string) {
      const inv = invoices.get(hash)!;
      return { status: inv.status, invoice_address: "", invoice: { currency: "Fibd", amount: `0x${inv.amount.toString(16)}`, data: { timestamp: "0x0", payment_hash: hash, attrs: [] } } };
    },
  };
  return { node: node as unknown as FiberClient, invoices };
}

function setup() {
  const merchant = fakeMerchant();
  const store = new OrderStore(join(mkdtempSync(join(tmpdir(), "week06-")), "orders.json"));
  return { merchant, store, service: new OrderService(store, merchant.node) };
}

test("[MOCK] order lifecycle CREATED -> AWAITING_PAYMENT -> PAID, only via node status", async () => {
  const { merchant, service } = setup();
  const order = service.createOrder("dev-event-ticket");
  assert.equal(order.status, "CREATED");
  assert.equal(order.amount, "1000000000");

  const awaiting = await service.requestPayment(order.id);
  assert.equal(awaiting.status, "AWAITING_PAYMENT");
  assert.equal((await service.verifyPayment(order.id)).order.status, "AWAITING_PAYMENT"); // Open

  merchant.invoices.get(awaiting.paymentHash!)!.status = "Paid";
  const first = await service.verifyPayment(order.id);
  const second = await service.verifyPayment(order.id);
  assert.equal(first.order.status, "PAID");
  assert.equal(first.changed, true);
  assert.equal(second.changed, false);
  await assert.rejects(service.requestPayment(order.id), /already paid/);
});

test("[MOCK] requesting payment twice returns the same open invoice", async () => {
  const { service } = setup();
  const order = service.createOrder("dev-event-ticket");
  const a = await service.requestPayment(order.id);
  const b = await service.requestPayment(order.id);
  assert.equal(a.paymentHash, b.paymentHash);
});

test("[MOCK] expired invoice -> EXPIRED; a new invoice replaces it", async () => {
  const { merchant, service } = setup();
  const order = service.createOrder("dev-event-ticket");
  const first = await service.requestPayment(order.id);
  merchant.invoices.get(first.paymentHash!)!.status = "Expired";
  assert.equal((await service.verifyPayment(order.id)).order.status, "EXPIRED");
  const renewed = await service.requestPayment(order.id);
  assert.equal(renewed.status, "AWAITING_PAYMENT");
  assert.notEqual(renewed.paymentHash, first.paymentHash);
  assert.deepEqual(renewed.expiredPaymentHashes, [first.paymentHash]);
});

test("[MOCK] an invoice paid just before expiry is not replaced", async () => {
  const { merchant, store, service } = setup();
  const order = await service.requestPayment(service.createOrder("dev-event-ticket").id);
  merchant.invoices.get(order.paymentHash!)!.status = "Paid";
  store.save({ ...store.get(order.id)!, invoiceExpiresAt: new Date(0).toISOString() }); // looks expired locally
  const result = await service.requestPayment(order.id).catch((e: Error) => e.message);
  assert.match(String(result), /already paid/);
  assert.equal(service.getOrder(order.id).status, "PAID");
});

test("[MOCK] paid amount must match the order amount", async () => {
  const { merchant, service } = setup();
  const order = await service.requestPayment(service.createOrder("dev-event-ticket").id);
  const inv = merchant.invoices.get(order.paymentHash!)!;
  inv.status = "Paid";
  inv.amount = 1n;
  await assert.rejects(service.verifyPayment(order.id), /does not match/);
  assert.equal(service.getOrder(order.id).status, "AWAITING_PAYMENT");
});

test("unknown product is rejected; price is never taken from the client", () => {
  const { service } = setup();
  assert.throws(() => service.createOrder("free-ticket"), /Unknown product/);
});

test("order store survives a reload from disk", async () => {
  const { store, service } = setup();
  const order = service.createOrder("dev-event-ticket");
  const reloaded = new OrderStore((store as unknown as { file: string }).file);
  assert.equal(reloaded.get(order.id)?.status, "CREATED");
});

test("payment service input validation (no node needed)", async () => {
  assert.equal(parseAmount("10"), 1_000_000_000n);
  assert.throws(() => parseAmount("0"), /greater than 0/);
  assert.throws(() => parseAmount("1000.5"), /must not exceed/);
  const noNode = { parseInvoice: async () => { throw new Error("should not be called"); } };
  await assert.rejects(decodeInvoice(noNode, "lnbc1abc"), /Not a Fiber invoice/);
  await assert.rejects(decodeInvoice(noNode, "fibt100000001xyz"), /Only devnet/);
});

test("devnet invoice prefix check accepts any amount digits (regression: fibd5…)", async () => {
  const parsed = { currency: "Fibd", amount: "0x1dcd6500", data: { timestamp: `0x${Date.now().toString(16)}`, payment_hash: "0x01", attrs: [] } };
  const node = { parseInvoice: async () => parsed };
  for (const inv of ["fibd500000000qxyz", "fibd10000000001pxyz", "fibd1pxyz"]) {
    assert.equal((await decodeInvoice(node, inv)).paymentHash, "0x01");
  }
});
