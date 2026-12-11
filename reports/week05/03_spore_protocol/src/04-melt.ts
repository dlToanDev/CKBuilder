/**
 * Lesson 03 Step 04 (action) - melt the lifecycle Spore, signed by its
 * current owner (#6). Refuses to touch any other Spore. Broadcasts once.
 */
import { meltSpore } from "@ckb-ccc/spore";

import { Report, fail } from "./lib/report";
import {
  capacityFlow,
  ckb,
  connectDevnet,
  devnetSigner,
  getDevnetSporeScripts,
  getLiveCell,
  readJson,
  waitForCommit,
  writeJson,
} from "./lib/devnet";
import { ACCOUNTS, ASSETS, FILES, decodeSporeData } from "./lib/spore";
import type { TransferRecord } from "./03-transfer";

export type MeltRecord = {
  sporeId: string;
  txHash: string;
  ownerAccount: number;
  ownerLockArgs: string;
  meltedOutPoint: { txHash: string; index: number };
  sporeCapacity: string;
  ownerPlainInputs: string;
  ownerOutputs: string;
  fee: string;
  netRecovered: string;
};

const report = new Report("03", "04", "SPORE MELT (ACTION)");
const LOG = "data/logs/04-melt-action.json";

async function main() {
  const existing = readJson<MeltRecord>(FILES.melt);
  if (existing) {
    report.section("TRANSACTION");
    report.kv("Existing melt", existing.txHash);
    report.check("Melt already recorded", "SKIPPED", "no new transaction sent");
    return report.finish(LOG);
  }

  const transfer = readJson<TransferRecord>(FILES.transfer);
  if (!transfer) throw new Error("Missing transfer record; run npm run transfer first");

  const { client } = await connectDevnet();
  const scripts = getDevnetSporeScripts();
  const owner = devnetSigner(client, ACCOUNTS.recipient);
  const ownerLock = (await owner.getRecommendedAddressObj()).script;

  // Safety: only the lifecycle test asset may be melted.
  const live = await getLiveCell(transfer.txHash, transfer.outputIndex);
  if (live.status !== "live") throw new Error("Lifecycle Spore cell is not live");
  const decoded = decodeSporeData(live.cell.data.content);
  if (decoded.content !== ASSETS.lifecycle.content) {
    throw new Error("Refusing to melt: cell content is not the lifecycle test asset");
  }
  const sporeCapacity = BigInt(live.cell.output.capacity);

  const { tx } = await meltSpore({ signer: owner, id: transfer.sporeId, scripts: [scripts.spore] });
  // The melted Spore's capacity flows into the owner's change output.
  await tx.completeFeeBy(owner);

  if (tx.outputs.some(o => o.type?.args === transfer.sporeId)) {
    throw new Error("Melt transaction must not recreate the Spore");
  }

  const flow = await capacityFlow(tx, client);
  let ownerPlainInputs = 0n;
  for (const input of tx.inputs) {
    const cell = await input.getCell(client);
    if (cell.cellOutput.lock.eq(ownerLock) && !cell.cellOutput.type) ownerPlainInputs += cell.cellOutput.capacity;
  }
  const ownerOutputs = tx.outputs.filter(o => o.lock.eq(ownerLock)).reduce((s, o) => s + o.capacity, 0n);
  const netRecovered = ownerOutputs - ownerPlainInputs;

  const txHash = await owner.sendTransaction(tx);
  const record: MeltRecord = {
    sporeId: transfer.sporeId,
    txHash,
    ownerAccount: ACCOUNTS.recipient,
    ownerLockArgs: ownerLock.args,
    meltedOutPoint: { txHash: transfer.txHash, index: transfer.outputIndex },
    sporeCapacity: sporeCapacity.toString(),
    ownerPlainInputs: ownerPlainInputs.toString(),
    ownerOutputs: ownerOutputs.toString(),
    fee: flow.fee.toString(),
    netRecovered: netRecovered.toString(),
  };
  writeJson(FILES.melt, record);

  report.section("TRANSACTION");
  report.kv("Spore ID", transfer.sporeId);
  report.kv("Owner", `#${ACCOUNTS.recipient} ${ownerLock.args}`);
  report.kv("Tx hash", txHash);
  report.kv("Spore capacity", ckb(sporeCapacity));
  report.kv("Fee", ckb(flow.fee));
  report.kv("Net recovered", ckb(netRecovered));
  const commit = await waitForCommit(txHash);
  report.expect("Melt committed", commit.status === "committed");
  report.expect("Net recovered = Spore capacity - fee", netRecovered === sporeCapacity - flow.fee);
  report.note("Run `npm run verify:melt` for the full read-only verification.");
  report.evidence.melt = record;
  report.finish(LOG);
}

main().catch(error => fail(report, LOG, error));
