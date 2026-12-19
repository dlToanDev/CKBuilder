// REAL DEVNET TESTS: these talk to the running Fiber Forge nodes and move test CKB.
// Run `npm run network:setup` first. Each run spends about 25 CKB of Alice's channel balance.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { ckbToShannons } from "../../shared/amounts.js";
import { devnetNodes, WEEK06_DIR } from "../../shared/config.js";
import { findChannelWith, sleep } from "../../shared/fiber.js";
import { createInvoice, getInvoice, getPaymentStatus, sendPayment } from "../../02_payment_service/src/payment-service.js";
import { ReliablePayer } from "../../04_payment_reliability/src/reliable-payer.js";
import { OrderStore } from "../../05_order_payment/src/order-store.js";
import { OrderService } from "../../05_order_payment/src/order-service.js";

const { alice, bob, charlie } = devnetNodes();

test("[DEVNET] topology: Alice-Bob and Bob-Charlie ready, no direct Alice-Charlie channel", async () => {
  const [b, c] = await Promise.all([bob.client.nodeInfo(), charlie.client.nodeInfo()]);
  const ab = findChannelWith(await alice.client.listChannels(b.pubkey), b.pubkey);
  const bc = findChannelWith(await bob.client.listChannels(c.pubkey), c.pubkey);
  assert.ok(ab?.is_public && ab.enabled);
  assert.ok(bc?.is_public && bc.enabled);
  assert.equal((await alice.client.listChannels(c.pubkey)).length, 0);
  assert.ok(BigInt(ab.local_balance) > ckbToShannons("100"), "Alice needs >100 CKB outbound");
  assert.ok(BigInt(bc.local_balance) > ckbToShannons("100"), "Bob needs >100 CKB outbound");
});

test("[DEVNET] invoice -> multi-hop payment -> Paid on both nodes", async () => {
  const inv = await createInvoice(charlie.client, { amountCkb: "3", description: "devnet test" });
  const sent = await sendPayment(alice.client, inv.invoiceAddress);
  const final = await getPaymentStatus(alice.client, sent.paymentHash, 30_000);
  assert.equal(final.status, "Success");
  assert.equal(final.fee, 300_000n); // 0.1% of 3 CKB (300,000,000 shannons)
  assert.equal((await getInvoice(charlie.client, inv.paymentHash)).status, "Paid");
});

test("[DEVNET] reliable payer never pays an invoice twice", async () => {
  const inv = await createInvoice(charlie.client, { amountCkb: "1", description: "devnet dup test" });
  const payer = new ReliablePayer(alice.client);
  const first = await payer.payInvoice(inv.invoiceAddress);
  const second = await payer.payInvoice(inv.invoiceAddress);
  assert.equal(first.result.outcome, "PAID");
  assert.equal(second.result.outcome, "ALREADY_PAID");
  assert.equal(second.sends, 0);
});

test("[DEVNET] order is PAID only after the merchant node sees the payment", async () => {
  const store = new OrderStore(join(mkdtempSync(join(tmpdir(), "week06-devnet-")), "orders.json"));
  const orders = new OrderService(store, charlie.client);
  const order = await orders.requestPayment(orders.createOrder("dev-event-ticket").id);
  assert.equal((await orders.verifyPayment(order.id)).order.status, "AWAITING_PAYMENT");
  await new ReliablePayer(alice.client).payInvoice(order.invoice!);
  const verified = await orders.verifyPayment(order.id);
  assert.equal(verified.order.status, "PAID");
  assert.equal((await orders.verifyPayment(order.id)).changed, false);
});

// ---- checkout backend over HTTP, on a separate port --------------------------
const PORT = 3061;
const server = spawn(process.execPath, ["--import", "tsx", join(WEEK06_DIR, "06_fiber_checkout/src/server.ts")], {
  env: { ...process.env, CHECKOUT_PORT: String(PORT) },
  stdio: "ignore",
});
after(() => server.kill());

async function http(method: string, path: string, body?: unknown) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, type: res.headers.get("content-type"), body: res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text() };
}

test("[DEVNET] checkout API: order -> invoice + QR -> devnet payment -> verified PAID", async () => {
  for (let i = 0; i < 40; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/api/product`).then(() => true, () => false)) break;
    await sleep(250);
  }
  const created = await http("POST", "/api/orders", { productId: "dev-event-ticket" });
  assert.equal(created.status, 201);
  assert.equal(created.body.status, "AWAITING_PAYMENT");
  assert.match(created.body.invoice, /^fibd/);

  const qr = await http("GET", `/api/orders/${created.body.id}/qr.svg`);
  assert.equal(qr.status, 200);
  assert.equal(qr.type, "image/svg+xml");

  const before = await http("POST", `/api/orders/${created.body.id}/verify`);
  assert.equal(before.body.status, "AWAITING_PAYMENT");

  const pay = await http("POST", `/api/orders/${created.body.id}/devnet-pay`);
  assert.equal(pay.body.outcome, "PAID");
  const verified = await http("POST", `/api/orders/${created.body.id}/verify`);
  assert.equal(verified.body.status, "PAID");
  assert.equal(verified.body.invoiceStatus, "Paid");

  const again = await http("POST", `/api/orders/${created.body.id}/devnet-pay`);
  assert.equal(again.status, 400); // order already PAID, nothing to pay
  assert.equal((await http("POST", "/api/orders", { productId: "nope" })).status, 400);
});
