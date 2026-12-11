/**
 * Lesson 03 Step 04 (verify) - read-only verification of the melt and of
 * capacity recovery, computed from the committed transaction.
 */
import { ccc } from "@ckb-ccc/core";

import { Report, fail } from "./lib/report";
import {
  ckb,
  connectDevnet,
  getDevnetSporeScripts,
  getLiveCell,
  getTransactionStatus,
  readJson,
  rpc,
  toScript,
} from "./lib/devnet";
import { FILES } from "./lib/spore";
import type { MintRecord } from "./02-mint";
import type { MeltRecord } from "./04-melt";

const report = new Report("03", "04", "SPORE MELT & CAPACITY RECOVERY (VERIFY)");

async function main() {
  const { identity } = await connectDevnet();
  const melt = readJson<MeltRecord>(FILES.melt);
  const genesis = readJson<MintRecord>(FILES.mint("genesis"));

  report.section("ENVIRONMENT");
  report.kv("Chain / tip", `${identity.chain} / ${identity.tipNumber}`);
  if (!melt || !genesis) {
    report.check("Melt record present", "FAIL", "run npm run melt");
    return report.finish(FILES.meltLog);
  }

  const tx = await getTransactionStatus(melt.txHash);
  const raw = tx.transaction;
  const ownerLock = toScript(raw.outputs[0].lock);

  report.section("TRANSACTION");
  report.kv("Melted Spore", melt.sporeId);
  report.kv("Tx hash", melt.txHash);
  report.kv("Block", tx.blockNumber ?? "-");
  report.kv("Signed by owner", `#${melt.ownerAccount} ${melt.ownerLockArgs}`);

  report.section("VALIDATION");
  report.expect("Melt committed", tx.status === "committed", tx.status);

  // Recompute capacity flow from committed inputs and outputs
  let sporeCapacity = 0n;
  let ownerPlainInputs = 0n;
  let inputsCap = 0n;
  let consumesSpore = false;
  const spendsRecordedOutPoint = raw.inputs.some(
    (i: { previous_output: { tx_hash: string; index: string } }) =>
      i.previous_output.tx_hash === melt.meltedOutPoint.txHash && Number(i.previous_output.index) === melt.meltedOutPoint.index
  );
  for (const input of raw.inputs) {
    const prev = await rpc("get_transaction", [input.previous_output.tx_hash]);
    const out = prev.transaction.outputs[Number(input.previous_output.index)];
    inputsCap += BigInt(out.capacity);
    if (out.type && out.type.args === melt.sporeId) {
      consumesSpore = true;
      sporeCapacity = BigInt(out.capacity);
    } else if (!out.type && out.lock.args === melt.ownerLockArgs) {
      ownerPlainInputs += BigInt(out.capacity);
    }
  }
  const outputsCap = raw.outputs.reduce((s: bigint, o: { capacity: string }) => s + BigInt(o.capacity), 0n);
  const ownerOutputs = raw.outputs
    .filter((o: { lock: { args: string } }) => o.lock.args === melt.ownerLockArgs)
    .reduce((s: bigint, o: { capacity: string }) => s + BigInt(o.capacity), 0n);
  const fee = inputsCap - outputsCap;
  const netRecovered = ownerOutputs - ownerPlainInputs;

  report.expect("Spore cell is an input", consumesSpore && spendsRecordedOutPoint);
  const noSporeOutput = !raw.outputs.some((o: { type?: { args: string } }) => o.type?.args === melt.sporeId);
  report.expect("No output recreates the Spore", noSporeOutput);

  const old = await getLiveCell(melt.meltedOutPoint.txHash, melt.meltedOutPoint.index);
  report.expect("Melted cell no longer live", old.status !== "live", old.status);

  const spore = ccc.ScriptInfo.from(getDevnetSporeScripts().spore);
  const remaining = await rpc("get_cells", [
    { script: { code_hash: spore.codeHash, hash_type: spore.hashType, args: melt.sporeId }, script_type: "type", script_search_mode: "exact" },
    "asc",
    "0x10",
  ]);
  report.expect("No live cell carries the melted Spore ID", remaining.objects.length === 0);

  report.section("CAPACITY");
  report.kv("Spore capacity freed", ckb(sporeCapacity));
  report.kv("Owner plain inputs", ckb(ownerPlainInputs));
  report.kv("Owner outputs", ckb(ownerOutputs));
  report.kv("Fee (in - out)", ckb(fee));
  report.kv("Net recovered", ckb(netRecovered));
  report.expect("Net recovered = freed - fee", netRecovered === sporeCapacity - fee && fee > 0n);
  report.expect("Matches action record", netRecovered.toString() === melt.netRecovered && fee.toString() === melt.fee);

  report.section("PRESERVED ASSET");
  const g = await getLiveCell(genesis.txHash, genesis.outputIndex);
  report.kv("Genesis Pass", genesis.sporeId.slice(0, 22) + "...");
  report.expect("Genesis Pass still live with owner", g.status === "live" && g.cell.output.lock.args === genesis.ownerLockArgs);

  report.evidence.melt = { record: melt, block: tx.blockNumber, sporeCapacity, ownerPlainInputs, ownerOutputs, fee, netRecovered, ownerLock: ownerLock.args };
  report.finish(FILES.meltLog);
}

main().catch(error => fail(report, FILES.meltLog, error));
