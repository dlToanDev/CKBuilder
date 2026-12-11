/**
 * Lesson 04 Step 03 (action) - withdraw phase 1: convert the deposit cell
 * into a withdrawing cell (same lock/type/capacity, data = deposit block
 * number, deposit block hash in header_deps). Broadcasts once.
 */
import { ccc } from "@ckb-ccc/core";

import { Report, fail } from "./lib/report";
import { capacityFlow, ckb, connectDevnet, devnetSigner, getLiveCell, readJson, rpc, waitForCommit, writeJson } from "./lib/devnet";
import { ACCOUNTS, FILES, encodeWithdrawData } from "./lib/dao";
import type { DepositRecord } from "./02-deposit";

export type WithdrawRecord = {
  txHash: string;
  outputIndex: number;
  depositOutPoint: { txHash: string; index: number };
  depositBlockHash: string;
  depositBlockNumber: string;
  capacity: string;
  fee: string;
};

// `--security-fixture`: phase 1 for the Step 05 security fixture deposit (never claimed)
const SECURITY = process.argv.includes("--security-fixture");
const IN = SECURITY ? FILES.securityDeposit : FILES.deposit;
const OUT = SECURITY ? FILES.securityWithdraw : FILES.withdraw;
const report = new Report("04", "03", SECURITY ? "DAO PHASE-2 SECURITY FIXTURE PHASE 1 (ACTION)" : "DAO WITHDRAW PHASE 1 (ACTION)");
const LOG = SECURITY ? "data/logs/03-security-fixture-prepare-action.json" : "data/logs/03-withdraw-prepare-action.json";

async function main() {
  const existing = readJson<WithdrawRecord>(OUT);
  if (existing) {
    report.section("TRANSACTION");
    report.kv("Existing phase 1", existing.txHash);
    report.check("Phase 1 already recorded", "SKIPPED", "no new transaction sent");
    return report.finish(LOG);
  }
  const deposit = readJson<DepositRecord>(IN);
  if (!deposit) throw new Error(`Missing ${IN}; run ${SECURITY ? "npm run security-fixture" : "npm run deposit"}`);

  const { client } = await connectDevnet();
  const signer = devnetSigner(client, ACCOUNTS.depositor);
  const dao = await client.getKnownScript(ccc.KnownScript.NervosDao);

  const live = await getLiveCell(deposit.txHash, deposit.outputIndex);
  if (live.status !== "live") throw new Error("Deposit cell is not live");
  const txInfo = await rpc("get_transaction", [deposit.txHash]);
  if (txInfo.tx_status.status !== "committed") throw new Error("Deposit not committed");
  const depositHeader = await rpc("get_header", [txInfo.tx_status.block_hash]);
  const depositBlockNumber = BigInt(depositHeader.number);

  const depositCell = await client.getCell({ txHash: deposit.txHash, index: deposit.outputIndex });
  if (!depositCell) throw new Error("Deposit cell not found");

  const tx = ccc.Transaction.from({
    inputs: [{ previousOutput: depositCell.outPoint }],
    outputs: [depositCell.cellOutput], // same lock, type and capacity
    outputsData: [encodeWithdrawData(depositBlockNumber)],
    headerDeps: [depositHeader.hash],
  });
  await tx.addCellDepInfos(client, dao.cellDeps);
  await tx.completeFeeBy(signer);

  if (tx.outputs[0].capacity !== depositCell.cellOutput.capacity) {
    throw new Error("Withdrawing cell capacity must equal the deposit capacity");
  }

  const flow = await capacityFlow(tx, client);
  const txHash = await signer.sendTransaction(tx);
  const record: WithdrawRecord = {
    txHash,
    outputIndex: 0,
    depositOutPoint: { txHash: deposit.txHash, index: deposit.outputIndex },
    depositBlockHash: depositHeader.hash,
    depositBlockNumber: depositBlockNumber.toString(),
    capacity: depositCell.cellOutput.capacity.toString(),
    fee: flow.fee.toString(),
  };
  writeJson(OUT, record);

  report.section("TRANSACTION");
  report.kv("Tx hash", txHash);
  report.kv("Deposit block", `${depositBlockNumber} ${depositHeader.hash.slice(0, 18)}...`);
  report.kv("Withdrawing cell", ckb(depositCell.cellOutput.capacity));
  report.kv("Fee", ckb(flow.fee));
  const commit = await waitForCommit(txHash);
  report.expect("Phase 1 committed", commit.status === "committed");
  report.note("Run `npm run verify:withdraw-prepare` for compensation and maturity.");
  report.finish(LOG);
}

main().catch(error => fail(report, LOG, error));
