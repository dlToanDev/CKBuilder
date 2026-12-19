// Lesson 02 demo: Charlie creates an invoice, Alice pays it, both sides verify the result.
// Then the error paths: invalid input, invalid invoice, expired invoice, unreachable RPC.

import { formatCkb } from "../../shared/amounts.js";
import { devnetNodes } from "../../shared/config.js";
import { FiberClient, sleep } from "../../shared/fiber.js";
import { check, field, section, title } from "../../shared/print.js";
import {
  createInvoice,
  getInvoice,
  getPaymentStatus,
  parseAmount,
  PaymentServiceError,
  sendPayment,
} from "./payment-service.js";

/** Runs a step that is expected to fail and prints the error code it failed with. */
async function expectError(label: string, expectedCode: string, step: () => Promise<unknown>) {
  try {
    await step();
    check(false, `${label}: expected ${expectedCode} but it succeeded`);
  } catch (error) {
    const code = error instanceof PaymentServiceError ? error.code : (error as Error).name;
    check(code === expectedCode, `${label} -> ${code}`);
    console.log(`         ${(error as Error).message.slice(0, 110)}`);
  }
}

async function main() {
  const { alice, charlie } = devnetNodes();
  title("Lesson 02 - Fiber payment service (Devnet: Charlie = payee, Alice = payer)");

  section("1. Charlie creates an invoice");
  const invoice = await createInvoice(charlie.client, { amountCkb: "10", description: "Lesson 02 invoice", expirySeconds: 900 });
  field("amount", formatCkb(invoice.amount));
  field("payment hash", invoice.paymentHash);
  field("expires at", invoice.expiresAt ? new Date(invoice.expiresAt).toISOString() : "never");
  field("invoice", invoice.invoiceAddress.slice(0, 60) + "…");
  field("invoice status", (await getInvoice(charlie.client, invoice.paymentHash)).status);

  section("2. Alice pays the invoice (multi-hop through Bob)");
  const sent = await sendPayment(alice.client, invoice.invoiceAddress);
  field("send_payment reply", sent.status);
  const payment = await getPaymentStatus(alice.client, sent.paymentHash, 30_000);
  const paidInvoice = await getInvoice(charlie.client, invoice.paymentHash);
  field("payment status (Alice)", payment.status + (payment.failedError ? ` - ${payment.failedError}` : ""));
  field("routing fee", formatCkb(payment.fee));
  field("invoice status (Charlie)", paidInvoice.status);
  check(payment.status === "Success" && paidInvoice.status === "Paid", "payment verified on both nodes");

  section("3. Error handling");
  await expectError("amount 'abc'", "INVALID_INPUT", async () => parseAmount("abc"));
  await expectError("amount '0'", "INVALID_INPUT", async () => parseAmount("0"));
  await expectError("amount '5000'", "INVALID_INPUT", async () => parseAmount("5000"));
  await expectError("garbage invoice", "INVALID_INVOICE", () => sendPayment(alice.client, "hello"));
  // A real invoice with one changed character: the node rejects the bech32 checksum
  const tampered = invoice.invoiceAddress.slice(0, -1) + (invoice.invoiceAddress.endsWith("q") ? "p" : "q");
  await expectError("tampered invoice", "INVALID_INVOICE", () => sendPayment(alice.client, tampered));

  const shortLived = await createInvoice(charlie.client, { amountCkb: "1", description: "expires in 2s", expirySeconds: 2 });
  console.log("         (waiting 3 s for a 2-second invoice to expire)");
  await sleep(3000);
  field("expired invoice status", (await getInvoice(charlie.client, shortLived.paymentHash)).status);
  await expectError("pay expired invoice", "INVOICE_EXPIRED", () => sendPayment(alice.client, shortLived.invoiceAddress));
  await expectError("node expiry check (bypass service)", "INVOICE_EXPIRED", () =>
    alice.client.sendPayment({ invoice: shortLived.invoiceAddress }).catch((e) => {
      throw new PaymentServiceError(/expired/.test(e.message) ? "INVOICE_EXPIRED" : "NODE_REJECTED", e.message);
    }),
  );

  const offline = new FiberClient("http://127.0.0.1:8399", 2000);
  await expectError("RPC on closed port 8399", "RPC_UNAVAILABLE", () => getPaymentStatus(offline, invoice.paymentHash));
}

main().catch((error) => {
  console.error(`\nLesson 02 failed: ${error.message}`);
  process.exit(1);
});
