/**
 * Lesson 03 Step 03 (action) - transfer the lifecycle Spore #5 -> #6.
 * Broadcasts once; with an existing record it only reports it.
 */
import { transferSpore } from "@ckb-ccc/spore";

import { Report, fail } from "./lib/report";
import {
  capacityFlow,
  ckb,
  connectDevnet,
  devnetSigner,
  findOutputIndexByTypeArgs,
  getDevnetSporeScripts,
  getLiveCell,
  readJson,
  waitForCommit,
  writeJson,
} from "./lib/devnet";
import { ACCOUNTS, FILES } from "./lib/spore";
import type { MintRecord } from "./02-mint";

export type TransferRecord = {
  sporeId: string;
  txHash: string;
  outputIndex: number;
  fromAccount: number;
  toAccount: number;
  fromLockArgs: string;
  toLockArgs: string;
  previousOutPoint: { txHash: string; index: number };
  inputsCapacity: string;
  outputsCapacity: string;
  fee: string;
};

const report = new Report("03", "03", "SPORE TRANSFER (ACTION)");
const LOG = "data/logs/03-transfer-action.json";

async function main() {
  const existing = readJson<TransferRecord>(FILES.transfer);
  if (existing) {
    report.section("TRANSACTION");
    report.kv("Existing transfer", existing.txHash);
    report.check("Transfer already recorded", "SKIPPED", "no new transaction sent");
    return report.finish(LOG);
  }

  const mint = readJson<MintRecord>(FILES.mint("lifecycle"));
  if (!mint) throw new Error(`Missing ${FILES.mint("lifecycle")}; run npm run mint first`);

  const { client } = await connectDevnet();
  const scripts = getDevnetSporeScripts();
  const sender = devnetSigner(client, ACCOUNTS.owner);
  const recipient = devnetSigner(client, ACCOUNTS.recipient);
  const fromLock = (await sender.getRecommendedAddressObj()).script;
  const toLock = (await recipient.getRecommendedAddressObj()).script;

  const live = await getLiveCell(mint.txHash, mint.outputIndex);
  if (live.status !== "live") throw new Error("Lifecycle Spore mint output is not live");

  const { tx } = await transferSpore({ signer: sender, id: mint.sporeId, to: toLock, scripts: [scripts.spore] });
  // The Spore cell's capacity is carried over unchanged; the sender's plain
  // CKB cells pay the fee.
  await tx.completeFeeBy(sender);

  const outputIndex = findOutputIndexByTypeArgs(tx, mint.sporeId);
  const flow = await capacityFlow(tx, client);
  const txHash = await sender.sendTransaction(tx);

  const record: TransferRecord = {
    sporeId: mint.sporeId,
    txHash,
    outputIndex,
    fromAccount: ACCOUNTS.owner,
    toAccount: ACCOUNTS.recipient,
    fromLockArgs: fromLock.args,
    toLockArgs: toLock.args,
    previousOutPoint: { txHash: mint.txHash, index: mint.outputIndex },
    inputsCapacity: flow.inputs.toString(),
    outputsCapacity: flow.outputs.toString(),
    fee: flow.fee.toString(),
  };
  writeJson(FILES.transfer, record);

  report.section("TRANSACTION");
  report.kv("Spore ID", mint.sporeId);
  report.kv("From", `#${ACCOUNTS.owner} ${fromLock.args}`);
  report.kv("To", `#${ACCOUNTS.recipient} ${toLock.args}`);
  report.kv("Tx hash", txHash);
  report.kv("Inputs / outputs", `${tx.inputs.length} / ${tx.outputs.length}`);
  report.kv("Fee", ckb(flow.fee));
  const commit = await waitForCommit(txHash);
  report.expect("Transfer committed", commit.status === "committed");
  report.note("Run `npm run verify:transfer` for the full read-only verification.");
  report.finish(LOG);
}

main().catch(error => fail(report, LOG, error));
