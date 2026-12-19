// Lesson 05 demo: an event-ticket order paid over Fiber and verified by the merchant node.
// Charlie (node2) is the merchant; Alice (node0) is the customer paying through Bob.

import { join } from "node:path";
import { formatCkb } from "../../shared/amounts.js";
import { devnetNodes, WEEK06_DIR } from "../../shared/config.js";
import { sleep } from "../../shared/fiber.js";
import { check, field, section, table, title } from "../../shared/print.js";
import { ReliablePayer } from "../../04_payment_reliability/src/reliable-payer.js";
import { OrderStore } from "./order-store.js";
import { OrderService } from "./order-service.js";

async function main() {
  const { alice, charlie } = devnetNodes();
  const store = new OrderStore(join(WEEK06_DIR, "data", "orders-lesson05.json"));
  const orders = new OrderService(store, charlie.client);
  const customer = new ReliablePayer(alice.client);

  title("Lesson 05 - Order payment with Fiber (merchant Charlie, customer Alice, Devnet)");

  section("1. Create order");
  let order = orders.createOrder("dev-event-ticket");
  field("order id", order.id);
  field("product", `${order.productName}, ${formatCkb(BigInt(order.amount))}`);
  field("status", order.status);

  section("2. Merchant creates the Fiber invoice for the order");
  order = await orders.requestPayment(order.id);
  field("status", order.status);
  field("payment hash", order.paymentHash!);
  field("invoice", `${order.invoice!.slice(0, 50)}…`);
  const early = await orders.verifyPayment(order.id);
  field("verify before paying", `invoice ${early.invoiceStatus} -> order stays ${early.order.status}`);

  section("3. Customer pays, merchant verifies on its own node");
  const payment = await customer.payInvoice(order.invoice!);
  field("payment result (Alice)", payment.result.outcome);
  const verified = await orders.verifyPayment(order.id);
  field("invoice status (Charlie)", verified.invoiceStatus);
  field("order status", `${verified.order.status}  (paid at ${verified.order.paidAt})`);

  section("4. Duplicate processing");
  const again = await orders.verifyPayment(order.id);
  field("verify again", `changed=${again.changed}, status ${again.order.status}`);
  const repay = await customer.payInvoice(order.invoice!);
  field("pay same invoice again", `${repay.result.outcome}, send_payment calls: ${repay.sends}`);
  const paidForHash = orders.listOrders().filter((o) => o.paymentHash === order.paymentHash && o.status === "PAID");

  section("5. An invoice that expires unpaid");
  const late = orders.createOrder("dev-event-ticket");
  await orders.requestPayment(late.id, 2n);
  await sleep(3000);
  const expired = await orders.verifyPayment(late.id);
  field("order", `${late.id}: invoice ${expired.invoiceStatus} -> ${expired.order.status}`);

  section("Orders from this run");
  table(
    ["Order", "Amount", "Status", "Payment hash"],
    [verified.order, expired.order].map((o) => [o.id, formatCkb(BigInt(o.amount)), o.status, `${o.paymentHash!.slice(0, 22)}…`]),
  );
  console.log();
  check(early.order.status === "AWAITING_PAYMENT", "order not paid before the node saw a payment");
  check(verified.changed && verified.order.status === "PAID", "order moved to PAID after node verification");
  check(!again.changed && repay.sends === 0 && paidForHash.length === 1, "duplicate processing: no second payment, one PAID order");
  check(expired.order.status === "EXPIRED", "expired invoice does not mark the order paid");
}

main().catch((error) => {
  console.error(`\nLesson 05 failed: ${error.message}`);
  process.exit(1);
});
