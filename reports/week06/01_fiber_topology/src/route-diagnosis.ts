// Read-only route diagnosis for Alice -> Bob -> Charlie. Sends NOTHING: only dry_run and
// build_router calls. Used to find why the original week06 network said "no path found".
//
//   npx tsx 01_fiber_topology/src/route-diagnosis.ts [amountCkb]
//   FIBER_ALICE_RPC=http://127.0.0.1:8201 FIBER_BOB_RPC=http://127.0.0.1:8202 \
//   FIBER_CHARLIE_RPC=http://127.0.0.1:8203 npx tsx 01_fiber_topology/src/route-diagnosis.ts
//
// Pathfinding (send_payment) uses the sender's payment history: after a hop fails with
// TemporaryChannelFailure, fnn lowers the success probability of that channel for amounts
// near the failed amount, and the history is stored in the node's database (it survives a
// restart). build_router takes explicit hops and does not apply that history, so comparing
// the two tells "the graph/liquidity is wrong" apart from "the sender's history blocks it".

import { ckbToShannons, formatCkb, fromHex } from "../../shared/amounts.js";
import { devnetNodes } from "../../shared/config.js";
import { field, section, title } from "../../shared/print.js";
import type { FiberClient } from "../../shared/fiber.js";

const amount = ckbToShannons(process.argv[2] ?? "10");

async function pathfindingWorks(alice: FiberClient, charlieKey: string, value: bigint) {
  return alice
    .sendPayment({ targetPubkey: charlieKey, amount: value, keysend: true, dryRun: true })
    .then(() => "ok", (e: Error) => e.message);
}

async function main() {
  const { alice, bob, charlie } = devnetNodes();
  const [b, c] = await Promise.all([bob.client.nodeInfo(), charlie.client.nodeInfo()]);
  title(`Route diagnosis Alice -> Bob -> Charlie for ${formatCkb(amount)} (dry runs only)`);

  section("Graph as Alice sees it (graph_channels)");
  for (const ch of await alice.client.graphChannels()) {
    const ends = [ch.node1, ch.node2].map((k) => (k === b.pubkey ? "Bob" : k === c.pubkey ? "Charlie" : "Alice"));
    field(`${ends[0]} - ${ends[1]}`, `capacity ${formatCkb(fromHex(ch.capacity))}, enabled ${ch.update_info_of_node1?.enabled}/${ch.update_info_of_node2?.enabled}, fee ${fromHex(ch.update_info_of_node1?.fee_rate)}/${fromHex(ch.update_info_of_node2?.fee_rate)} ppm`);
  }

  section("Pathfinding vs explicit route");
  const viaPathfinding = await pathfindingWorks(alice.client, c.pubkey, amount);
  field("send_payment dry_run", viaPathfinding);
  const viaRouter = await alice.client
    .buildRouter(amount, [b.pubkey, c.pubkey])
    .then((hops) => `ok, ${hops.length} hops, Bob receives ${formatCkb(fromHex(hops[0].amount_received))}`, (e: Error) => e.message);
  field("build_router (Bob, Charlie)", viaRouter);

  if (viaPathfinding !== "ok") {
    // Largest amount pathfinding still accepts, by bisection (each probe is a dry run)
    let low = 0n;
    let high = amount;
    while (high - low > ckbToShannons("0.001")) {
      const mid = (low + high) / 2n;
      if ((await pathfindingWorks(alice.client, c.pubkey, mid)) === "ok") low = mid;
      else high = mid;
    }
    field("max amount pathfinding accepts", formatCkb(low));
    if (viaRouter.startsWith("ok")) {
      console.log("\n  The explicit route works but pathfinding refuses it: the sender's payment history");
      console.log("  is penalising a hop. One successful payment over that hop (send_payment_with_router)");
      console.log("  records a success and clears it; otherwise the penalty fades over time.");
    }
  }
}

main().catch((error) => {
  console.error(`\nDiagnosis failed: ${error.message}`);
  process.exit(1);
});
