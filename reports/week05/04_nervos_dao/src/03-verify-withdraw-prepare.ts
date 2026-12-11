/**
 * Lesson 04 Step 03 (verify) - phase 1 verification, compensation (local
 * integer formula vs CCC vs node RPC) and maturity. Read-only.
 */
import { ccc } from "@ckb-ccc/core";

import { Report, fail } from "./lib/report";
import { ckb, connectDevnet, getLiveCell, getTransactionStatus, readJson, rpc, toScript } from "./lib/devnet";
import {
  FILES,
  absoluteEpochSince,
  daoOccupiedCapacity,
  decodeDaoData,
  decodeDaoField,
  epochFromHeader,
  epochReached,
  epochToString,
  epochValue,
  formatAr,
  maximumWithdraw,
  minimalSinceEpoch,
} from "./lib/dao";
import type { WithdrawRecord } from "./03-withdraw-prepare";

const report = new Report("04", "03", "DAO WITHDRAW PHASE 1 & COMPENSATION (VERIFY)");

async function loadDaoTimeline(w: WithdrawRecord) {
  const depositHeader = await rpc("get_header", [w.depositBlockHash]);
  const wtx = await getTransactionStatus(w.txHash);
  if (wtx.status !== "committed") return { depositHeader, wtx, withdrawHeader: undefined };
  const withdrawHeader = await rpc("get_header_by_number", ["0x" + wtx.blockNumber!.toString(16)]);
  return { depositHeader, wtx, withdrawHeader };
}

async function main() {
  const { client, identity } = await connectDevnet();
  const w = readJson<WithdrawRecord>(FILES.withdraw);
  report.section("ENVIRONMENT");
  report.kv("Chain / tip", `${identity.chain} / ${identity.tipNumber}`);
  if (!w) {
    report.check("Phase 1 record present", "FAIL", "run npm run withdraw-prepare");
    return report.finish(FILES.withdrawLog);
  }

  const { depositHeader, wtx, withdrawHeader } = await loadDaoTimeline(w);
  const raw = wtx.transaction;
  const dao = await client.getKnownScript(ccc.KnownScript.NervosDao);

  report.section("TRANSACTION");
  report.kv("Phase 1 tx", w.txHash);
  report.kv("Deposit block", `${depositHeader.number ? BigInt(depositHeader.number) : "-"} (${w.depositBlockHash.slice(0, 14)}...)`);
  report.kv("Phase 1 block", wtx.blockNumber ?? "-");

  report.section("VALIDATION");
  report.expect("Phase 1 committed", wtx.status === "committed", wtx.status);
  const consumesDeposit = raw.inputs.some(
    (i: { previous_output: { tx_hash: string; index: string } }) =>
      i.previous_output.tx_hash === w.depositOutPoint.txHash && Number(i.previous_output.index) === w.depositOutPoint.index
  );
  const depositLive = await getLiveCell(w.depositOutPoint.txHash, w.depositOutPoint.index);
  report.expect("Deposit cell consumed by phase 1", consumesDeposit && depositLive.status !== "live");
  const out = raw.outputs[w.outputIndex];
  const data = decodeDaoData(raw.outputs_data[w.outputIndex]);
  report.expect("Header deps include deposit block", raw.header_deps.includes(w.depositBlockHash));
  report.expect("Same lock/type, same capacity", toScript(out.type).codeHash === dao.codeHash && BigInt(out.capacity) === BigInt(w.capacity));
  report.expect(
    "Data = deposit block number (u64 LE)",
    data.kind === "withdrawing" && data.depositBlockNumber === BigInt(depositHeader.number),
    raw.outputs_data[w.outputIndex]
  );
  const withdrawingLive = await getLiveCell(w.txHash, w.outputIndex);
  const claim = readJson<{ txHash: string }>(FILES.claim);
  report.expect(
    "Withdrawing cell live (or consumed by phase 2)",
    withdrawingLive.status === "live" || !!claim,
    withdrawingLive.status === "live" ? "WITHDRAWING" : "CLAIMED"
  );

  if (!withdrawHeader) return report.finish(FILES.withdrawLog);

  report.section("COMPENSATION (RFC 0023, integer math)");
  const arM = decodeDaoField(depositHeader.dao).ar;
  const arN = decodeDaoField(withdrawHeader.dao).ar;
  const total = BigInt(w.capacity);
  const occupied = daoOccupiedCapacity().shannons;
  const local = maximumWithdraw(total, occupied, arM, arN);
  const dh = await client.getHeaderByHash(w.depositBlockHash);
  const wh = await client.getHeaderByHash(withdrawHeader.hash);
  if (!dh || !wh) throw new Error("Headers not found");
  const viaCcc = ccc.calcDaoProfit(total - occupied, dh, wh);
  const rpcMax = BigInt(await rpc("calculate_dao_maximum_withdraw", [{ tx_hash: w.depositOutPoint.txHash, index: "0x" + w.depositOutPoint.index.toString(16) }, withdrawHeader.hash]));

  report.kv("AR_m (deposit)", formatAr(arM));
  report.kv("AR_n (phase 1)", formatAr(arN));
  report.kv("Counted (c_t - c_o)", `${ckb(total)} - ${ckb(occupied)}`);
  report.kv("Max withdraw (local)", ckb(local.max));
  report.kv("Max withdraw (RPC)", ckb(rpcMax));
  report.kv("Compensation", `${ckb(local.compensation)} (${local.compensation} shannons)`);
  report.expect("Local formula = node RPC", local.max === rpcMax);
  report.expect("Local formula = CCC calcDaoProfit", viaCcc === local.compensation, `CCC ${viaCcc} shannons`);
  report.note("Compensation offsets secondary-issuance dilution; it is not a fixed yield.");

  report.section("MATURITY");
  const depositEpoch = epochFromHeader(depositHeader.epoch);
  const withdrawEpoch = epochFromHeader(withdrawHeader.epoch);
  const minimal = minimalSinceEpoch(depositEpoch, withdrawEpoch);
  const tip = await rpc("get_tip_header");
  const current = epochFromHeader(tip.epoch);
  const cccClaim = ccc.calcDaoClaimEpoch(dh, wh);
  report.kv("Deposit epoch", epochToString(depositEpoch));
  report.kv("Phase 1 epoch", epochToString(withdrawEpoch));
  report.kv("Earliest claim epoch", epochToString(minimal));
  report.kv("Since (absolute epoch)", "0x" + absoluteEpochSince(minimal).toString(16));
  report.kv("Current epoch", epochToString(current));
  const reached = epochReached(current, minimal);
  const remaining = Math.max(0, epochValue(minimal) - epochValue(current));
  report.kv("Remaining", reached ? "0 (mature)" : `${remaining.toFixed(3)} epochs`);
  report.expect(
    "Claim epoch matches CCC calcDaoClaimEpoch",
    cccClaim.integer === minimal.number && cccClaim.numerator === minimal.index && cccClaim.denominator === minimal.length
  );
  report.kv("Maturity status", reached ? "MATURE (phase 2 allowed)" : "PENDING_MATURITY (phase 2 is Step 04)");

  report.evidence.withdraw = {
    record: w,
    depositHeader: { number: depositHeader.number, hash: depositHeader.hash, epoch: epochToString(depositEpoch), ar: arM },
    withdrawHeader: { number: withdrawHeader.number, hash: withdrawHeader.hash, epoch: epochToString(withdrawEpoch), ar: arN },
    compensation: { local, rpcMax, ccc: viaCcc },
    maturity: { minimal: epochToString(minimal), since: absoluteEpochSince(minimal), current: epochToString(current), reached, remainingEpochs: remaining },
  };
  report.finish(FILES.withdrawLog);
}

main().catch(error => fail(report, FILES.withdrawLog, error));
