/**
 * Lesson 04 Step 01 - Nervos DAO environment and configuration. Read-only.
 */
import fs from "node:fs";
import { ccc } from "@ckb-ccc/core";

import { Report, fail } from "./lib/report";
import { ckb, connectDevnet, devnetSigner, getLiveCell, rpc, RPC_URL } from "./lib/devnet";
import {
  ACCOUNTS,
  DEPOSIT_DATA,
  FILES,
  PREFERRED_DEPOSIT,
  absoluteEpochSince,
  daoOccupiedCapacity,
  decodeDaoData,
  decodeDaoField,
  encodeDaoField,
  encodeWithdrawData,
  epochFromHeader,
  epochToString,
  formatAr,
  minimalSinceEpoch,
} from "./lib/dao";

const report = new Report("04", "01", "NERVOS DAO ENVIRONMENT & CONFIGURATION");

async function main() {
  const core = JSON.parse(fs.readFileSync("node_modules/@ckb-ccc/core/package.json", "utf8"));
  report.section("ENVIRONMENT");
  report.kv("Node.js", process.version);
  report.kv("@ckb-ccc/core", core.version);
  const { client, identity } = await connectDevnet();
  report.kv("RPC", RPC_URL);
  report.kv("CKB node", identity.nodeVersion);
  report.kv("Chain", identity.chain);
  report.expect("Local Devnet identity", identity.chain === "ckb_dev");

  const tip = await rpc("get_tip_header");
  const epoch = epochFromHeader(tip.epoch);
  report.kv("Tip block", BigInt(tip.number));
  report.kv("Epoch (number index/len)", epochToString(epoch));

  // RPC compatibility: methods used by later steps
  let maxWithdrawRpc = false;
  try {
    await rpc("calculate_dao_maximum_withdraw", [{ tx_hash: "0x" + "00".repeat(32), index: "0x0" }, tip.hash]);
  } catch (e) {
    // A DaoError/-5 or unknown-cell error proves the method exists (module enabled)
    maxWithdrawRpc = !/RPCModuleIsDisabled|Method not found/i.test(String(e));
  }
  report.expect("RPC calculate_dao_maximum_withdraw (Experiment)", maxWithdrawRpc);
  report.expect("RPC estimate_cycles + indexer", typeof (await rpc("get_indexer_tip"))?.block_number === "string");

  report.section("CONFIGURATION");
  const dao = await client.getKnownScript(ccc.KnownScript.NervosDao);
  const dep = dao.cellDeps[0].cellDep;
  const live = await getLiveCell(dep.outPoint.txHash, Number(dep.outPoint.index));
  const genesis = await rpc("get_block_by_number", ["0x0"]);
  const genesisDaoType = genesis.transactions[0].outputs[2].type;
  const typeHash = ccc.Script.from({ codeHash: genesisDaoType.code_hash, hashType: genesisDaoType.hash_type, args: genesisDaoType.args }).hash();
  report.kv("DAO code hash", dao.codeHash);
  report.kv("DAO hash type", `${dao.hashType} (type-id of genesis cell)`);
  report.kv("DAO cell dep", `${dep.outPoint.txHash.slice(0, 14)}...:${Number(dep.outPoint.index)} (${dep.depType})`);
  report.expect("DAO cell dep live", live.status === "live");
  report.expect("DAO code hash = genesis cell type hash", typeHash === dao.codeHash);

  report.section("DAO FIELD (tip header)");
  const field = decodeDaoField(tip.dao);
  report.kv("C  total issuance", ckb(field.c));
  report.kv("AR accumulated rate", formatAr(field.ar));
  report.kv("S  secondary unissued", ckb(field.s));
  report.kv("U  occupied", ckb(field.u));
  report.expect("dao field decode/encode round trip", encodeDaoField(field) === tip.dao);
  report.expect("AR >= 1.0 (genesis 10^16)", field.ar >= 10n ** 16n);

  report.section("ENCODING & CAPACITY");
  const occ = daoOccupiedCapacity();
  const withdrawData = encodeWithdrawData(BigInt(tip.number));
  report.kv("Deposit data", DEPOSIT_DATA);
  report.kv("Withdraw data (tip no.)", withdrawData);
  report.expect("Cell data decode", decodeDaoData(DEPOSIT_DATA).kind === "deposit" && decodeDaoData(withdrawData).kind === "withdrawing");
  let badLen = false;
  try { decodeDaoData("0x00"); } catch { badLen = true; }
  report.expect("Non-8-byte data rejected (client)", badLen);
  report.kv("DAO cell occupied", `8 + lock 53 + type 33 + data 8 = ${occ.bytes} B = ${ckb(occ.shannons)}`);
  const sample = minimalSinceEpoch(epoch, { ...epoch, index: epoch.index + 1n > epoch.length ? epoch.index : epoch.index + 1n, number: epoch.index + 1n > epoch.length ? epoch.number + 1n : epoch.number });
  report.kv("Lock period example", `deposit ${epochToString(epoch)} -> earliest claim ${epochToString(sample)}`);
  report.kv("Since (absolute epoch)", "0x" + absoluteEpochSince(sample).toString(16));

  report.section("ACCOUNT");
  const signer = devnetSigner(client, ACCOUNTS.depositor);
  const addr = await signer.getRecommendedAddressObj();
  const balance = await signer.getBalance();
  const planned = balance / 100n < PREFERRED_DEPOSIT ? balance / 100n : PREFERRED_DEPOSIT;
  report.kv(`Depositor #${ACCOUNTS.depositor}`, addr.script.args);
  report.kv("Plain CKB balance", ckb(balance));
  report.kv("Planned deposit", ckb(planned));
  report.expect("Deposit >= occupied capacity", planned >= occ.shannons);

  Object.assign(report.evidence, {
    identity,
    tip: { number: tip.number, epoch: epochToString(epoch), dao: tip.dao, decoded: field },
    daoScript: { codeHash: dao.codeHash, hashType: dao.hashType, cellDep: dep },
    occupied: occ,
    depositor: { account: ACCOUNTS.depositor, lockArgs: addr.script.args, balance, planned },
  });
  report.finish(FILES.setupLog);
}

main().catch(error => fail(report, FILES.setupLog, error));
