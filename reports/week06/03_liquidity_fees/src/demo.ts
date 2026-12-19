// Lesson 03 demo: channel liquidity vs on-chain balance, fixing missing outbound
// liquidity with a payment in the opposite direction, and routing fees (estimated vs actual).

import { ckbToShannons, formatCkb, formatDelta, fromHex } from "../../shared/amounts.js";
import { config, devnetNodes } from "../../shared/config.js";
import { waitForPaymentResult, type FiberClient } from "../../shared/fiber.js";
import { check, field, section, table, title } from "../../shared/print.js";
import { estimateRouteFee } from "./fees.js";
import { findSide, inspectLiquidity, onChainBalance, type ChannelSide } from "./liquidity.js";

const BUFFER = ckbToShannons("1");
const FEE_TEST_AMOUNT = ckbToShannons("10");

function printSides(sides: ChannelSide[]) {
  table(
    ["Side", "State", "Local", "Remote", "TLC out/in", "Outbound", "Fee ppm"],
    sides.map((s) => [
      `${s.node} -> ${s.peer}`,
      s.state + (s.enabled ? "" : " (disabled)"),
      formatCkb(s.local),
      formatCkb(s.remote),
      `${formatCkb(s.offeredTlc)} / ${formatCkb(s.receivedTlc)}`,
      formatCkb(s.outbound),
      String(s.feeRatePpm),
    ]),
  );
}

/** Real payment: `payee` issues an invoice and `payer` pays it. Returns the final payment. */
async function pay(payer: FiberClient, payee: FiberClient, amount: bigint, description: string) {
  const invoice = await payee.newInvoice({ amount, description, expirySeconds: 600n });
  const sent = await payer.sendPayment({ invoice: invoice.invoice_address });
  const payment = await waitForPaymentResult(payer, sent.payment_hash);
  if (payment.status !== "Success") throw new Error(`${description} failed: ${payment.failed_error}`);
  return payment;
}

async function main() {
  const { alice, bob, charlie } = devnetNodes();
  const nodes = [alice, bob, charlie];
  title("Lesson 03 - Channel liquidity and routing fees (Devnet)");

  // ---- 1. initial balances --------------------------------------------------
  section("1. Channel balances (from list_channels on each node)");
  const initial = await inspectLiquidity(nodes);
  printSides(initial);
  const bobWallet = await onChainBalance(bob.client, config.ckbRpc);
  field("Bob on-chain wallet", `${formatCkb(bobWallet)}  <- not usable inside a channel`);

  // ---- 2. detect insufficient outbound liquidity -------------------------------
  // Bob wants to pay Alice more than he holds on his side of their channel. His large
  // on-chain wallet does not help: only his local channel balance can be sent.
  section("2. Bob -> Alice: can Bob send more than his outbound liquidity?");
  const bobToAlice = findSide(initial, "Bob", "Alice");
  const wanted = bobToAlice.outbound + ckbToShannons("10");
  const shortfall = wanted - bobToAlice.outbound;
  field("requested amount", formatCkb(wanted));
  field("Bob outbound to Alice", formatCkb(bobToAlice.outbound));
  field("local check", `insufficient, short by ${formatCkb(shortfall)}`);
  const aliceKey = (await alice.client.nodeInfo()).pubkey;
  const probeBefore = await bob.client
    .sendPayment({ targetPubkey: aliceKey, amount: wanted, keysend: true, dryRun: true })
    .then(() => "route found", (e: Error) => `rejected: ${e.message.replace("Send payment error: ", "")}`);
  field("node dry_run", probeBefore);

  // ---- 3. reverse payment moves liquidity to Bob's side ---------------------------
  section("3. Rebalance: Alice pays Bob (real payment, opposite direction)");
  const rebalance = shortfall + BUFFER;
  await pay(alice.client, bob.client, rebalance, "Lesson 03 rebalance");
  field("Alice paid Bob", `${formatCkb(rebalance)} (shortfall + ${formatCkb(BUFFER)} buffer)`);
  const afterRebalance = await inspectLiquidity(nodes);
  const bobToAliceAfter = findSide(afterRebalance, "Bob", "Alice");
  field("Bob outbound to Alice", `${formatCkb(bobToAlice.outbound)} -> ${formatCkb(bobToAliceAfter.outbound)}`);
  const probeAfter = await bob.client
    .sendPayment({ targetPubkey: aliceKey, amount: wanted, keysend: true, dryRun: true })
    .then(() => "route found", (e: Error) => `rejected: ${e.message}`);
  field("node dry_run (again)", `${probeAfter}  (probe only, nothing sent)`);

  // ---- 4. routing fee: estimate vs actual ---------------------------------------
  section("4. Routing fee for Alice -> Bob -> Charlie, 10 CKB");
  const charlieKey = (await charlie.client.nodeInfo()).pubkey;
  const bobKey = (await bob.client.nodeInfo()).pubkey;
  // Alice's view of Bob's fee policy comes from gossip (graph_channels).
  const graphChannel = (await alice.client.graphChannels()).find(
    (c) => [c.node1, c.node2].includes(bobKey) && [c.node1, c.node2].includes(charlieKey),
  );
  if (!graphChannel) throw new Error("Alice's graph does not have the Bob-Charlie channel");
  const bobPolicy = graphChannel.node1 === bobKey ? graphChannel.update_info_of_node1 : graphChannel.update_info_of_node2;
  const bobRate = fromHex(bobPolicy?.fee_rate);
  const estimated = estimateRouteFee(FEE_TEST_AMOUNT, [bobRate]);
  const invoice = await charlie.client.newInvoice({ amount: FEE_TEST_AMOUNT, description: "Lesson 03 fee test", expirySeconds: 600n });
  const dryRun = await alice.client.sendPayment({ invoice: invoice.invoice_address, dryRun: true });
  const aliceBefore = findSide(afterRebalance, "Alice", "Bob").local;
  const sent = await alice.client.sendPayment({ invoice: invoice.invoice_address });
  const payment = await waitForPaymentResult(alice.client, sent.payment_hash);
  const aliceAfter = findSide(await inspectLiquidity(nodes), "Alice", "Bob").local;
  const balanceFee = aliceBefore - aliceAfter - FEE_TEST_AMOUNT;

  field("Bob's fee rate (gossip)", `${bobRate} ppm = ${Number(bobRate) / 10_000}%`);
  field("estimate (formula)", `ceil(10 CKB x ${bobRate} / 1,000,000) = ${formatCkb(estimated)}`);
  field("estimate (node dry_run)", formatCkb(fromHex(dryRun.fee)));
  field("payment", `${payment.status}  ${payment.payment_hash.slice(0, 18)}…`);
  field("actual fee (get_payment)", formatCkb(fromHex(payment.fee)));
  field("actual (balance change)", `${formatDelta(aliceAfter - aliceBefore)} - 10 CKB amount = ${formatCkb(balanceFee)}`);
  console.log();
  check(probeBefore.startsWith("rejected") && probeAfter === "route found", "liquidity problem detected, then fixed by a real payment");
  check(payment.status === "Success", "real 10 CKB multi-hop payment succeeded");
  check(estimated === fromHex(payment.fee) && balanceFee === fromHex(payment.fee), "estimated fee == actual fee");
}

main().catch((error) => {
  console.error(`\nLesson 03 failed: ${error.message}`);
  process.exit(1);
});
