/**
 * Lesson 04 Step 02 (verify) - read-only verification of the DAO deposit.
 */
import { ccc } from "@ckb-ccc/core";

import { Report, fail } from "./lib/report";
import { ckb, connectDevnet, devnetSigner, getLiveCell, getTransactionStatus, readJson, rpc, toScript } from "./lib/devnet";
import { ACCOUNTS, FILES, daoOccupiedCapacity, decodeDaoData, decodeDaoField, epochFromHeader, epochToString, formatAr } from "./lib/dao";
import type { DepositRecord } from "./02-deposit";

const report = new Report("04", "02", "NERVOS DAO DEPOSIT (VERIFY)");

async function main() {
  const { client, identity } = await connectDevnet();
  const deposit = readJson<DepositRecord>(FILES.deposit);
  report.section("ENVIRONMENT");
  report.kv("Chain / tip", `${identity.chain} / ${identity.tipNumber} (epoch ${identity.epoch})`);
  if (!deposit) {
    report.check("Deposit record present", "FAIL", "run npm run deposit");
    return report.finish(FILES.depositLog);
  }

  const lock = (await devnetSigner(client, ACCOUNTS.depositor).getRecommendedAddressObj()).script;
  const dao = await client.getKnownScript(ccc.KnownScript.NervosDao);
  const tx = await getTransactionStatus(deposit.txHash);
  const raw = tx.transaction;
  const header = tx.status === "committed" ? await rpc("get_header_by_number", ["0x" + tx.blockNumber!.toString(16)]) : undefined;

  report.section("TRANSACTION");
  report.kv("Tx hash", deposit.txHash);
  report.kv("Block", tx.blockNumber ?? "-");
  report.kv("Block hash", header?.hash ?? "-");
  report.kv("Deposit epoch", header ? epochToString(epochFromHeader(header.epoch)) : "-");
  report.kv("AR at deposit", header ? formatAr(decodeDaoField(header.dao).ar) : "-");

  report.section("VALIDATION");
  report.expect("Deposit committed", tx.status === "committed", tx.status);
  const out = raw.outputs[deposit.outputIndex];
  const data: string = raw.outputs_data[deposit.outputIndex];
  const type = toScript(out.type);
  report.kv("Deposit capacity", ckb(BigInt(out.capacity)));
  report.expect("Type = Nervos DAO (args empty)", type.codeHash === dao.codeHash && type.hashType === dao.hashType && type.args === "0x");
  report.expect("Data = 8 zero bytes (deposit)", decodeDaoData(data).kind === "deposit" && data === "0x0000000000000000");
  report.expect("Lock = depositor #7", toScript(out.lock).eq(lock));
  report.expect("Capacity >= 102 CKB occupied", BigInt(out.capacity) >= daoOccupiedCapacity().shannons);

  let plain = true;
  for (const input of raw.inputs) {
    const prev = await rpc("get_transaction", [input.previous_output.tx_hash]);
    const i = Number(input.previous_output.index);
    if (prev.transaction.outputs[i].type || prev.transaction.outputs_data[i] !== "0x") plain = false;
  }
  report.expect("Funded only by plain CKB cells", plain, `${raw.inputs.length} input(s)`);

  const live = await getLiveCell(deposit.txHash, deposit.outputIndex);
  const withdraw = readJson<{ txHash: string }>(FILES.withdraw);
  if (live.status === "live") {
    report.expect("Deposit cell live (state: DEPOSITED)", true);
  } else {
    const w = withdraw ? await getTransactionStatus(withdraw.txHash) : undefined;
    const spentByPhase1 = w?.transaction.inputs.some(
      (i: { previous_output: { tx_hash: string; index: string } }) => i.previous_output.tx_hash === deposit.txHash && Number(i.previous_output.index) === deposit.outputIndex
    );
    report.expect("Deposit cell consumed only by phase 1 (state: WITHDRAWING)", !!spentByPhase1);
  }

  report.evidence.deposit = { record: deposit, status: tx.status, block: tx.blockNumber, header, liveStatus: live.status };
  report.finish(FILES.depositLog);
}

main().catch(error => fail(report, FILES.depositLog, error));
