// Small CLI around the payment service, for trying things by hand:
//   npx tsx 02_payment_service/src/cli.ts invoice 10 "coffee"   (Charlie creates an invoice)
//   npx tsx 02_payment_service/src/cli.ts pay fibd1...           (Alice pays it)
//   npx tsx 02_payment_service/src/cli.ts status 0x<payment hash>

import { formatCkb } from "../../shared/amounts.js";
import { devnetNodes } from "../../shared/config.js";
import { createInvoice, getInvoice, getPaymentStatus, sendPayment } from "./payment-service.js";

const [command, arg, description] = process.argv.slice(2);
const { alice, charlie } = devnetNodes();

async function main() {
  if (command === "invoice" && arg) {
    const inv = await createInvoice(charlie.client, { amountCkb: arg, description: description ?? "cli invoice" });
    console.log({ ...inv, amount: formatCkb(inv.amount) });
  } else if (command === "pay" && arg) {
    const sent = await sendPayment(alice.client, arg);
    const final = await getPaymentStatus(alice.client, sent.paymentHash, 30_000);
    console.log({ ...final, fee: formatCkb(final.fee) });
  } else if (command === "status" && arg) {
    const payment = await getPaymentStatus(alice.client, arg).catch((e: Error) => e.message);
    const invoice = await getInvoice(charlie.client, arg).catch((e: Error) => e.message);
    console.log({ alicePayment: payment, charlieInvoice: invoice }, );
  } else {
    console.log("usage: cli.ts invoice <ckb> [description] | pay <invoice> | status <payment hash>");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`${error.name}: ${error.message}`);
  process.exit(1);
});
