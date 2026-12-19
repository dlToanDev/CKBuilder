// Lesson 04 demo: the ReliablePayer against real devnet situations, plus one clearly
// labelled MOCK case for "node accepted the payment but the reply timed out".

import { createHash, randomBytes } from "node:crypto";
import { ckbToShannons } from "../../shared/amounts.js";
import { devnetNodes } from "../../shared/config.js";
import { FiberClient, findChannelWith, sleep } from "../../shared/fiber.js";
import { table, title } from "../../shared/print.js";
import { MockNode } from "./mock-node.js";
import { ReliablePayer, type PayReport } from "./reliable-payer.js";

const rows: string[][] = [];

function record(scenario: string, source: "REAL DEVNET" | "REAL NETWORK" | "MOCK", report: PayReport, expected: string) {
  const r = report.result;
  const detail = r.outcome === "FAILED" ? r.kind : r.outcome === "PENDING" ? r.status : `fee ${Number(r.fee) / 1e8} CKB`;
  const pass = r.outcome === expected || (r.outcome === "FAILED" && r.kind === expected);
  rows.push([pass ? "PASS" : "FAIL", scenario, source, r.outcome, detail, String(report.attempts), String(report.sends)]);
}

/** Waits until Alice's graph shows the channel with the given `enabled` flag on both sides it knows. */
async function waitForGossip(node: FiberClient, outpoint: string | null, enabled: boolean) {
  for (let i = 0; i < 30; i++) {
    const channel = (await node.graphChannels()).find((c) => c.channel_outpoint === outpoint);
    const flags = [channel?.update_info_of_node1?.enabled, channel?.update_info_of_node2?.enabled];
    if (enabled ? flags.every((f) => f === true) : flags.includes(false)) return;
    await sleep(500);
  }
  throw new Error(`gossip did not show enabled=${enabled} within 15 s`);
}

function printResults() {
  table(["Check", "Scenario", "Source", "Outcome", "Detail", "Attempts", "Sends"], rows);
}

async function main() {
  const { alice, bob, charlie } = devnetNodes();
  const payer = new ReliablePayer(alice.client, { maxAttempts: 3, retryDelayMs: 500, settleWaitMs: 20_000 });
  const invoice = async (ckb: string, expirySeconds = 600n) =>
    (await charlie.client.newInvoice({ amount: ckbToShannons(ckb), description: "Lesson 04", expirySeconds })).invoice_address;

  title("Lesson 04 - Payment reliability (Alice pays Charlie's invoices)");

  // 1. normal payment, then the same invoice again
  const paid = await invoice("5");
  record("pay 5 CKB invoice", "REAL DEVNET", await payer.payInvoice(paid), "PAID");
  record("pay the same invoice again", "REAL DEVNET", await payer.payInvoice(paid), "ALREADY_PAID");

  // 2. two concurrent calls for one invoice share one run, so send_payment runs once
  const concurrent = await invoice("1");
  const [first, second] = await Promise.all([payer.payInvoice(concurrent), payer.payInvoice(concurrent)]);
  record("2 concurrent calls, 1 invoice", "REAL DEVNET", first === second ? first : { ...first, sends: first.sends + second.sends }, "PAID");

  // 3. controlled failures
  record("invoice larger than liquidity", "REAL DEVNET", await payer.payInvoice(await invoice("50000")), "INSUFFICIENT_LIQUIDITY");
  record("invalid invoice string", "REAL DEVNET", await payer.payInvoice("fibd1thisisnotaninvoice"), "INVALID_INVOICE");
  const expiring = await invoice("1", 1n);
  await sleep(2000);
  record("expired invoice", "REAL DEVNET", await payer.payInvoice(expiring), "INVOICE_EXPIRED");

  // 4. route not found: Bob disables his channel to Charlie (a routing policy). Alice
  // learns it through gossip and no longer has any route to Charlie.
  const charlieKey = (await charlie.client.nodeInfo()).pubkey;
  const bobToCharlie = findChannelWith(await bob.client.listChannels(charlieKey), charlieKey);
  if (!bobToCharlie) throw new Error("Bob-Charlie channel not found. Run npm run network:setup");
  const noRouteInvoice = await invoice("1");
  await bob.client.updateChannel(bobToCharlie.channel_id, { enabled: false });
  try {
    await waitForGossip(alice.client, bobToCharlie.channel_outpoint, false);
    record("Bob disabled channel to Charlie", "REAL DEVNET", await payer.payInvoice(noRouteInvoice), "NO_ROUTE");
  } finally {
    await bob.client.updateChannel(bobToCharlie.channel_id, { enabled: true });
    await waitForGossip(alice.client, bobToCharlie.channel_outpoint, true);
  }

  // 5. RPC timeout with retries: an unroutable address never answers (real network timeout).
  // Any decodable invoice works here; the payer never reaches a node.
  const unreachable = new ReliablePayer(new FiberClient("http://10.255.255.1:8227", 800), { maxAttempts: 3, retryDelayMs: 300 });
  record("RPC timeout, 3 attempts", "REAL NETWORK", await unreachable.payInvoice(await invoice("1")), "RPC_UNAVAILABLE");

  // 6. pending payment: a hold invoice keeps the payment Inflight until Charlie settles it
  const preimage = randomBytes(32);
  const hash = `0x${createHash("sha256").update(preimage).digest("hex")}`;
  const hold = (await charlie.client.newInvoice({ amount: ckbToShannons("2"), description: "Lesson 04 hold", expirySeconds: 600n, paymentHash: hash, hashAlgorithm: "sha256" })).invoice_address;
  const shortWait = new ReliablePayer(alice.client, { settleWaitMs: 3000 });
  record("hold invoice, not settled", "REAL DEVNET", await shortWait.payInvoice(hold), "PENDING");
  record("retry while still pending", "REAL DEVNET", await shortWait.payInvoice(hold), "PENDING");
  await charlie.client.settleInvoice(hash, `0x${preimage.toString("hex")}`);
  record("retry after Charlie settles", "REAL DEVNET", await shortWait.payInvoice(hold), "ALREADY_PAID");

  // 7. MOCK: node accepted the payment but the HTTP reply timed out
  const mock = new MockNode(["timeout-after-accept"], ["Inflight", "Success"]);
  const mockReport = await new ReliablePayer(mock, { retryDelayMs: 50, pollMs: 10 }).payInvoice("fibd1mockinvoice");
  record("send timed out after accept", "MOCK", mockReport, "PAID");

  printResults();
  console.log("\n  Sends = how many times send_payment was really called. Pending and already-paid");
  console.log("  payments are never sent again; after a timeout the status is checked before any retry.");
  console.log("\n  Log of the MOCK case:");
  mockReport.log.forEach((line) => console.log(`    ${line}`));
  if (rows.some((r) => r[0] === "FAIL")) process.exitCode = 1;
}

main().catch((error) => {
  printResults();
  console.error(`\nLesson 04 failed: ${error.message}`);
  process.exit(1);
});
