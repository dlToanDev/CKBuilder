/**
 * Lesson 04 Step 02 (action) - genuine Nervos DAO deposit by Account #7.
 * Broadcasts once; refuses if a deposit record exists or if any funding input
 * is not a plain CKB cell.
 */
import { ccc } from "@ckb-ccc/core";

import { Report, fail } from "./lib/report";
import { capacityFlow, ckb, connectDevnet, devnetSigner, readJson, waitForCommit, writeJson } from "./lib/devnet";
import { ACCOUNTS, DEPOSIT_DATA, FILES, PREFERRED_DEPOSIT, daoOccupiedCapacity } from "./lib/dao";

export type DepositRecord = {
  txHash: string;
  outputIndex: number;
  account: number;
  lockArgs: string;
  capacity: string;
  fee: string;
  fundingInputs: number;
};

// `--fixture` creates a separate 200 CKB deposit used only as the live input
// for Step 05 phase-1 negative dry runs; the main deposit is never touched.
// `--security-fixture` creates another 200 CKB deposit that Step 03 takes through
// phase 1 so Step 05 always has a live (immature) withdrawing cell for phase-2 dry runs.
const SECURITY = process.argv.includes("--security-fixture");
const FIXTURE = SECURITY || process.argv.includes("--fixture");
const RECORD = SECURITY ? FILES.securityDeposit : FIXTURE ? FILES.fixture : FILES.deposit;
const report = new Report("04", "02", SECURITY ? "DAO PHASE-2 SECURITY FIXTURE DEPOSIT (ACTION)" : FIXTURE ? "DAO SECURITY FIXTURE DEPOSIT (ACTION)" : "NERVOS DAO DEPOSIT (ACTION)");
const LOG = SECURITY ? "data/logs/02-security-fixture-deposit-action.json" : FIXTURE ? "data/logs/02-fixture-deposit-action.json" : "data/logs/02-deposit-action.json";

async function main() {
  const existing = readJson<DepositRecord>(RECORD);
  if (existing) {
    report.section("TRANSACTION");
    report.kv("Existing deposit", existing.txHash);
    report.check("Deposit already recorded", "SKIPPED", "no new transaction sent");
    return report.finish(LOG);
  }

  const { client } = await connectDevnet();
  const signer = devnetSigner(client, ACCOUNTS.depositor);
  const lock = (await signer.getRecommendedAddressObj()).script;
  const dao = await client.getKnownScript(ccc.KnownScript.NervosDao);

  const balance = await signer.getBalance();
  const amount = FIXTURE ? ccc.fixedPointFrom(200) : balance / 100n < PREFERRED_DEPOSIT ? balance / 100n : PREFERRED_DEPOSIT;
  if (amount < daoOccupiedCapacity().shannons) throw new Error("Balance too low for a DAO deposit");

  const tx = ccc.Transaction.from({
    outputs: [{ lock, type: { codeHash: dao.codeHash, hashType: dao.hashType, args: "0x" }, capacity: amount }],
    outputsData: [DEPOSIT_DATA],
  });
  await tx.addCellDepInfos(client, dao.cellDeps);
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);

  // Never fund with token, Spore or DAO cells.
  for (const input of tx.inputs) {
    const cell = await input.getCell(client);
    if (cell.cellOutput.type || cell.outputData !== "0x" || !cell.cellOutput.lock.eq(lock)) {
      throw new Error(`Refusing non-plain funding input ${input.previousOutput.txHash}:${input.previousOutput.index}`);
    }
  }

  const flow = await capacityFlow(tx, client);
  const txHash = await signer.sendTransaction(tx);
  const record: DepositRecord = {
    txHash,
    outputIndex: 0,
    account: ACCOUNTS.depositor,
    lockArgs: lock.args,
    capacity: amount.toString(),
    fee: flow.fee.toString(),
    fundingInputs: tx.inputs.length,
  };
  writeJson(RECORD, record);

  report.section("TRANSACTION");
  report.kv("Depositor", `#${ACCOUNTS.depositor} ${lock.args}`);
  report.kv("Deposit", ckb(amount));
  report.kv("Tx hash", txHash);
  report.kv("Fee", ckb(flow.fee));
  const commit = await waitForCommit(txHash);
  report.expect("Deposit committed", commit.status === "committed");
  report.note("Run `npm run verify:deposit` for the full read-only verification.");
  report.finish(LOG);
}

main().catch(error => fail(report, LOG, error));
