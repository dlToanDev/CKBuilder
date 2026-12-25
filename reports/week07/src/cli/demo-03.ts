// Lesson 02: one real micropayment, step by step, with the evidence that Toan2 forwarded it.

import { API_IDS } from "../types/domain.js";
import { channelSide, estimateRouteFee, formatCkb, formatDelta, fromHex, ckbToShannons } from "../fiber/week06.js";
import { FiberApiPayClient } from "./client.js";
import { check, ensureGateway, field, nodes, run, section, table, title, baseUrl } from "./runtime.js";

async function readSides() {
  const [toan2, toan3] = await Promise.all([nodes.toan2.nodeInfo(), nodes.toan3.nodeInfo()]);
  const [toan1Channels, toan2Channels] = await Promise.all([nodes.toan1.listChannels(), nodes.toan2.listChannels()]);
  const toToan2 = toan1Channels.find((c) => c.pubkey === toan2.pubkey);
  const toToan3 = toan2Channels.find((c) => c.pubkey === toan3.pubkey);
  if (!toToan2 || !toToan3) throw new Error("The Toan1-Toan2 or Toan2-Toan3 channel is missing");
  const ab = channelSide("Toan1", "Toan2", toToan2);
  const bc = channelSide("Toan2", "Toan3", toToan3);
  return {
    direct: toan1Channels.some((c) => c.pubkey === toan3.pubkey),
    toan2FeeRate: bc.feeRatePpm,
    toan1: ab.local,
    toan2FromToan1: ab.remote,
    toan2ToToan3: bc.local,
    toan3: bc.remote,
  };
}

run("Demo 03", async () => {
  title("Lesson 02 - Fiber micropayment: Toan1 -> Toan2 -> Toan3 (local Devnet)");
  const gateway = await ensureGateway();
  const client = new FiberApiPayClient({ baseUrl, payer: nodes.toan1, maxShannons: ckbToShannons("0.1") });
  const path = "/api/v1/hash";
  const body = { data: "Nervos CKB" };

  const first = await client.send(path, body);
  if (!("quote" in first)) throw new Error("Expected HTTP 402");
  const { quote } = first;
  const amount = BigInt(quote.amountShannons);
  section("1. Invoice from Toan3 (HTTP 402)");
  field("request ID", quote.requestId);
  field("API", `${quote.api} (one of ${API_IDS.length})`);
  field("payment hash", quote.paymentHash);
  field("amount", `${quote.amountCkb} CKB (${amount} shannons)`);

  section("2. Route check (dry run, sends nothing)");
  const before = await readSides();
  const dryRun = await nodes.toan1.sendPayment({ invoice: quote.invoice, dryRun: true });
  const expectedFee = estimateRouteFee(amount, [before.toan2FeeRate]);
  field("route found, fee", `${formatCkb(fromHex(dryRun.fee))} (calculated: ${formatCkb(expectedFee)})`);

  section("3. Real payment and merchant verification");
  const { sends } = await client.pay(quote);
  const reply = await client.send(path, body, { "X-Request-Id": quote.requestId, "X-Payment-Hash": quote.paymentHash });
  if (!("paid" in reply)) throw new Error("The merchant has not confirmed the payment yet");
  const [payerView, merchantView] = await Promise.all([nodes.toan1.getPayment(quote.paymentHash), nodes.toan3.getInvoice(quote.paymentHash)]);
  const { receipt } = reply.paid;
  const fee = fromHex(payerView.fee);
  field("Toan1's node", `${payerView.status}, ${sends} send`);
  field("Toan3's node", `${merchantView.status}, ${formatCkb(fromHex(merchantView.invoice.amount))}`);
  field("routing fee", formatCkb(fee));
  field("payment duration", receipt.durationMs === null ? "not measured" : `${receipt.durationMs} ms (sent -> verified)`);
  field("API result", JSON.stringify(reply.paid.result).slice(0, 78));

  section("4. Multi-hop evidence (channel balances)");
  const after = await readSides();
  const change = {
    toan1: after.toan1 - before.toan1,
    toan2In: after.toan2FromToan1 - before.toan2FromToan1,
    toan2Out: after.toan2ToToan3 - before.toan2ToToan3,
    toan3: after.toan3 - before.toan3,
  };
  table(["Channel side", "Before", "After", "Change"], [
    ["Toan1, to Toan2", formatCkb(before.toan1), formatCkb(after.toan1), formatDelta(change.toan1)],
    ["Toan2, from Toan1", formatCkb(before.toan2FromToan1), formatCkb(after.toan2FromToan1), formatDelta(change.toan2In)],
    ["Toan2, to Toan3", formatCkb(before.toan2ToToan3), formatCkb(after.toan2ToToan3), formatDelta(change.toan2Out)],
    ["Toan3, from Toan2", formatCkb(before.toan3), formatCkb(after.toan3), formatDelta(change.toan3)],
  ]);

  section("Checks");
  const results = [
    check(payerView.status === "Success" && merchantView.status === "Paid", "paid on both nodes; the gateway trusted only Toan3's answer"),
    check(receipt.paymentHash === quote.paymentHash && reply.paid.status === "COMPLETED", "the payment unlocked its own request"),
    check(fee === expectedFee && fromHex(dryRun.fee) === fee, "fee = dry run = calculation"),
    check(!before.direct, "Toan1 has no channel to Toan3"),
    check(change.toan2In === amount + fee && change.toan2Out === -amount && change.toan3 === amount, `Toan2 forwarded the payment and kept ${formatCkb(fee)}`),
  ];
  await gateway.stop();
  return results.every(Boolean);
});
