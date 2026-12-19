// Lesson 01: read the Alice -> Bob -> Charlie topology from the three Fiber nodes,
// check the channels, then make one real multi-hop payment and show that Bob forwarded it.

import { ckbToShannons, formatCkb, formatDelta, fromHex } from "../../shared/amounts.js";
import { devnetNodes, shortKey } from "../../shared/config.js";
import { findChannelWith, waitForPaymentResult, type Channel, type FiberClient } from "../../shared/fiber.js";
import { check, field, section, table, title } from "../../shared/print.js";

const PAYMENT_AMOUNT = ckbToShannons("10");

/** Local balance of `node` in its ready channel with `peerPubkey`. */
async function localBalance(node: FiberClient, peerPubkey: string): Promise<bigint> {
  const channel = findChannelWith(await node.listChannels(peerPubkey), peerPubkey);
  return channel ? fromHex(channel.local_balance) : 0n;
}

function channelRow(owner: string, peer: string, c: Channel): string[] {
  return [
    `${owner} -> ${peer}`,
    c.channel_id.slice(0, 10) + "…",
    c.state.state_name,
    c.is_public ? "yes" : "no",
    c.enabled ? "yes" : "no",
    formatCkb(fromHex(c.local_balance)),
    formatCkb(fromHex(c.remote_balance)),
  ];
}

async function main() {
  const { alice, bob, charlie } = devnetNodes();
  title("Lesson 01 - Fiber Network topology and a multi-hop payment (Devnet)");

  const [a, b, c] = await Promise.all([alice, bob, charlie].map((n) => n.client.nodeInfo()));

  // ---- 1. channels as each node sees them --------------------------------
  const [aliceChannels, bobChannels] = await Promise.all([alice.client.listChannels(), bob.client.listChannels()]);
  const aliceToBob = findChannelWith(aliceChannels, b.pubkey);
  const bobToCharlie = findChannelWith(bobChannels, c.pubkey);

  section("Nodes");
  table(
    ["Node", "RPC", "Pubkey", "Peers", "Channels"],
    [[alice, a], [bob, b], [charlie, c]].map(([n, info]) => {
      const node = n as typeof alice;
      const i = info as typeof a;
      return [`${node.name} (${node.label})`, node.client.url, shortKey(i.pubkey), String(fromHex(i.peers_count)), String(fromHex(i.channel_count))];
    }),
  );

  section("Channels (balances seen from the first node)");
  const rows: string[][] = [];
  if (aliceToBob) rows.push(channelRow("Alice", "Bob", aliceToBob));
  if (bobToCharlie) rows.push(channelRow("Bob", "Charlie", bobToCharlie));
  table(["Direction", "Channel", "State", "Public", "Enabled", "Outbound", "Inbound"], rows);

  console.log("\n  Alice (node0) ==> Bob (node1) ==> Charlie (node2)      no direct Alice-Charlie channel");

  // ---- 2. checks the payment depends on ------------------------------------
  section("Checks");
  const graph = await alice.client.graphChannels();
  const directChannels = await alice.client.listChannels(c.pubkey);
  const ok =
    check(Boolean(aliceToBob && aliceToBob.is_public && aliceToBob.enabled), "Alice-Bob channel ready, public, enabled") &&
    check(Boolean(bobToCharlie && bobToCharlie.is_public && bobToCharlie.enabled), "Bob-Charlie channel ready, public, enabled") &&
    check(directChannels.length === 0, "no direct Alice-Charlie channel") &&
    check(graph.length >= 2, `Alice's network graph knows ${graph.length} channels (gossip)`) &&
    check(fromHex(aliceToBob!.local_balance) > PAYMENT_AMOUNT, "Alice has outbound liquidity > 10 CKB to Bob") &&
    check(fromHex(bobToCharlie!.local_balance) > PAYMENT_AMOUNT, "Bob has outbound liquidity > 10 CKB to Charlie");
  if (!ok) throw new Error("Topology is not ready. Run: npm run network:setup");

  // ---- 3. route probe: dry_run builds a route but sends nothing -------------
  section("Route probe (dry_run - NOT a payment)");
  const invoice = await charlie.client.newInvoice({ amount: PAYMENT_AMOUNT, description: "Lesson 01 multi-hop payment", expirySeconds: 600n });
  const probe = await alice.client.sendPayment({ invoice: invoice.invoice_address, dryRun: true });
  field("route found", "yes");
  field("estimated fee", formatCkb(fromHex(probe.fee)));

  // ---- 4. real payment ----------------------------------------------------
  section("Real payment: Alice pays Charlie's invoice");
  const before = {
    aliceToBob: await localBalance(alice.client, b.pubkey),
    bobFromAlice: await localBalance(bob.client, a.pubkey),
    bobToCharlie: await localBalance(bob.client, c.pubkey),
    charlieFromBob: await localBalance(charlie.client, b.pubkey),
  };
  const sent = await alice.client.sendPayment({ invoice: invoice.invoice_address });
  const payment = await waitForPaymentResult(alice.client, sent.payment_hash);
  const invoiceAfter = await charlie.client.getInvoice(sent.payment_hash);
  field("payment hash", payment.payment_hash);
  field("amount", formatCkb(PAYMENT_AMOUNT));
  field("payment status (Alice)", payment.status + (payment.failed_error ? ` - ${payment.failed_error}` : ""));
  field("fee paid (Alice)", formatCkb(fromHex(payment.fee)));
  field("invoice status (Charlie)", invoiceAfter.status);

  // ---- 5. route evidence from balance changes -----------------------------
  // get_payment in fnn 0.9.0-rc7 does not return the route, so we prove the route by
  // reading the channel balances again: Bob's inbound side grows by amount + fee and
  // his outbound side shrinks by the amount. Only an intermediate hop moves like that.
  const after = {
    aliceToBob: await localBalance(alice.client, b.pubkey),
    bobFromAlice: await localBalance(bob.client, a.pubkey),
    bobToCharlie: await localBalance(bob.client, c.pubkey),
    charlieFromBob: await localBalance(charlie.client, b.pubkey),
  };
  section("Route evidence (local balance change in each channel)");
  table(
    ["Channel side", "Before", "After", "Change"],
    (Object.keys(before) as (keyof typeof before)[]).map((key) => [
      key.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase()),
      formatCkb(before[key]),
      formatCkb(after[key]),
      formatDelta(after[key] - before[key]),
    ]),
  );
  const bobEarned = after.bobFromAlice - before.bobFromAlice - (before.bobToCharlie - after.bobToCharlie);
  const routedViaBob = after.charlieFromBob - before.charlieFromBob === PAYMENT_AMOUNT && bobEarned === fromHex(payment.fee);
  console.log();
  check(payment.status === "Success", "payment status is Success");
  check(invoiceAfter.status === "Paid", "Charlie's invoice is Paid");
  check(routedViaBob, `route Alice -> Bob -> Charlie (Bob kept ${formatCkb(bobEarned)} fee)`);
}

main().catch((error) => {
  console.error(`\nLesson 01 failed: ${error.message}`);
  process.exit(1);
});
