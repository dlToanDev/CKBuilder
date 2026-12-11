/**
 * Lesson 04 Step 05 - DAO security tests and final verification.
 *   SCRIPT   signed transactions verified by the node via estimate_cycles,
 *            never broadcast; each negative test has a valid control
 *   ON-CHAIN committed transactions and live cells
 *   PENDING  operations that need maturity are reported as PENDING
 */
import { ccc } from "@ckb-ccc/core";

import { Report, fail } from "./lib/report";
import { ckb, connectDevnet, devnetSigner, getLiveCell, getTransactionStatus, loadDevnetKey, readJson, rpc } from "./lib/devnet";
import { describe, dryRun, forgeLockSignature, poolAccept, type DryRun } from "./lib/negative";
import {
  ACCOUNTS,
  DEPOSIT_DATA,
  FILES,
  absoluteEpochSince,
  daoOccupiedCapacity,
  decodeDaoField,
  encodeWithdrawData,
  epochFromHeader,
  epochReached,
  maximumWithdraw,
} from "./lib/dao";
import { buildClaimTx, claimContext } from "./lib/claim";
import type { DepositRecord } from "./02-deposit";
import type { WithdrawRecord } from "./03-withdraw-prepare";

const report = new Report("04", "05", "NERVOS DAO SECURITY & FINAL VERIFICATION");

function daoReject(r: DryRun, daoHash: string, code: number) {
  return !r.accepted && r.kind === "script" && /\.Type$/.test(r.source ?? "") && r.scriptCodeHash === daoHash && r.errorCode === code;
}

async function main() {
  const { client, identity } = await connectDevnet();
  const owner = devnetSigner(client, ACCOUNTS.depositor);
  const attacker = devnetSigner(client, ACCOUNTS.attacker);
  const ownerLock = (await owner.getRecommendedAddressObj()).script;
  const attackerLock = (await attacker.getRecommendedAddressObj()).script;
  const dao = await client.getKnownScript(ccc.KnownScript.NervosDao);
  const daoType = ccc.Script.from({ codeHash: dao.codeHash, hashType: dao.hashType, args: "0x" });
  // DAO uses hash_type "type": node errors identify it by its type hash
  const daoDataHash = dao.codeHash;

  const deposit = readJson<DepositRecord>(FILES.deposit);
  const fixture = readJson<DepositRecord>(FILES.fixture);
  const withdraw = readJson<WithdrawRecord>(FILES.withdraw);
  const claim = readJson<{ txHash: string }>(FILES.claim);
  if (!deposit || !withdraw || !fixture) throw new Error("Run npm run deposit, deposit:fixture and withdraw-prepare first");
  // Phase-2 dry runs need a LIVE withdrawing cell. Use the dedicated security
  // fixture (never claimed); fall back to the main cell only while it is unclaimed.
  const security = readJson<WithdrawRecord>(FILES.securityWithdraw);
  const target = security ?? (claim ? undefined : withdraw);
  if (!target) throw new Error("Main withdrawing cell already claimed: run npm run security-fixture once");

  report.section("ENVIRONMENT");
  report.kv("Chain / tip", `${identity.chain} / ${identity.tipNumber} (epoch ${identity.epoch})`);
  report.kv("Owner / attacker", `#${ACCOUNTS.depositor} / #${ACCOUNTS.attacker}`);
  report.kv("Broadcast", "none (estimate_cycles dry runs)");

  report.section("SCRIPT VALIDATION: DEPOSIT");
  async function depositTx(data: ccc.Hex, capacity = ccc.fixedPointFrom(500)) {
    const tx = ccc.Transaction.from({ outputs: [{ lock: ownerLock, type: daoType, capacity }], outputsData: [data] });
    await tx.addCellDepInfos(client, dao.cellDeps);
    await tx.completeInputsByCapacity(owner);
    await tx.completeFeeBy(owner);
    return owner.signTransaction(tx);
  }
  const d0 = await dryRun(client, await depositTx(DEPOSIT_DATA));
  report.expect("D0 Control: valid deposit", d0.accepted, describe(d0));
  const d1 = await dryRun(client, await depositTx("0x0100000000000000"));
  report.expect("D1 Non-zero data on new DAO cell", daoReject(d1, daoDataHash, -19), describe(d1));
  const d2 = await dryRun(client, await depositTx("0x00000000"));
  report.expect("D2 Data not 8 bytes", daoReject(d2, daoDataHash, -4), describe(d2));

  report.section("SCRIPT VALIDATION: PHASE 1 (fixture deposit)");
  const fxTx = await rpc("get_transaction", [fixture.txHash]);
  const fxHeader = await rpc("get_header", [fxTx.tx_status.block_hash]);
  const fxCell = await client.getCell({ txHash: fixture.txHash, index: fixture.outputIndex });
  if (!fxCell) throw new Error("Fixture deposit cell not found");
  async function phase1(mutate?: (tx: ccc.Transaction) => void) {
    const tx = ccc.Transaction.from({
      inputs: [{ previousOutput: fxCell!.outPoint }],
      outputs: [fxCell!.cellOutput],
      outputsData: [encodeWithdrawData(BigInt(fxHeader.number))],
      headerDeps: [fxHeader.hash],
    });
    await tx.addCellDepInfos(client, dao.cellDeps);
    await tx.completeFeeBy(owner);
    mutate?.(tx);
    return owner.signTransaction(tx);
  }
  const p0 = await dryRun(client, await phase1());
  report.expect("P0 Control: valid phase 1", p0.accepted, describe(p0));
  const p1 = await dryRun(client, await phase1(tx => { tx.outputs[0].capacity -= ccc.fixedPointFrom(1); }));
  report.expect("P1 Withdrawing capacity != deposit", daoReject(p1, daoDataHash, -20), describe(p1));
  const p2 = await dryRun(client, await phase1(tx => { tx.headerDeps = []; }));
  report.expect("P2 Missing deposit header dep", !p2.accepted && p2.kind === "script" && p2.scriptCodeHash === daoDataHash, describe(p2));
  const p3 = await dryRun(client, await phase1(tx => { tx.outputsData[0] = encodeWithdrawData(BigInt(fxHeader.number) - 1n); }));
  report.expect("P3 Wrong deposit block number", daoReject(p3, daoDataHash, -20), describe(p3));

  report.section(`SCRIPT VALIDATION: PHASE 2 (${security ? "security fixture" : "main"} withdrawing cell)`);
  report.kv("Withdrawing cell", `${target.txHash.slice(0, 18)}...:${target.outputIndex}`);
  const ctx = await claimContext(target);
  const tipEpochNum = BigInt((await rpc("get_tip_header")).epoch);
  const tipEpoch = epochFromHeader(tipEpochNum);
  const satisfiedSince = absoluteEpochSince({ number: tipEpoch.number, index: 0n, length: tipEpoch.length });

  async function claimTx(opts: Parameters<typeof buildClaimTx>[3] = {}, mutate?: (tx: ccc.Transaction) => void, signer = owner) {
    const { tx } = await buildClaimTx(client, signer, target!, opts);
    mutate?.(tx);
    return tx;
  }
  if (epochReached(tipEpoch, ctx.minimal)) {
    report.check("W0 Premature withdrawal", "SKIPPED", "target cell already mature");
  } else {
    // estimate_cycles skips since checks, so use full pool validation (not relayed)
    const w0 = await poolAccept(client, await owner.signTransaction(await claimTx()));
    const immature = !w0.accepted && /Immature/i.test(w0.message);
    report.expect("W0 Premature withdrawal (pool check)", immature, immature ? "TransactionFailedToVerify: Immature" : w0.message.slice(0, 60));
    report.evidence.w0 = w0;
  }
  const w1 = await dryRun(client, await owner.signTransaction(await claimTx({ since: satisfiedSince })));
  report.expect("W1 Since below deposit+180 epochs", daoReject(w1, daoDataHash, -17), describe(w1));
  const relative = (0x80n << 56n) | 1n; // relative block number, 1 block: satisfied
  const w2 = await dryRun(client, await owner.signTransaction(await claimTx({ since: relative })));
  report.expect("W2 Since not an absolute epoch", daoReject(w2, daoDataHash, -17), describe(w2));
  const w3 = await dryRun(client, await owner.signTransaction(await claimTx({ since: satisfiedSince, depositHeaderIndex: 1n })));
  report.expect("W3 Wrong header index in witness", daoReject(w3, daoDataHash, -14), describe(w3));
  const w4 = await dryRun(client, await owner.signTransaction(await claimTx({ since: satisfiedSince }, tx => { tx.headerDeps = [ctx.withdrawHeader.hash]; })));
  report.expect("W4 Deposit header missing from header_deps", !w4.accepted && w4.kind === "script" && w4.scriptCodeHash === daoDataHash, describe(w4));
  const secp = await client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);
  const stolen = await claimTx({ since: satisfiedSince, to: attackerLock }, undefined, attacker);
  await stolen.addCellDepInfos(client, secp.cellDeps);
  await forgeLockSignature(stolen, client, ownerLock, loadDevnetKey(ACCOUNTS.attacker));
  const w5 = await dryRun(client, stolen);
  report.expect("W5 Unauthorized withdrawal (wrong key)", !w5.accepted && w5.kind === "script" && w5.source === "Inputs[0].Lock" && w5.errorCode === -31, describe(w5));
  // estimate_cycles runs the DAO script without the pool's since/maturity check,
  // so the correct minimal since lets the capacity rule be exercised in isolation.
  const w7 = await dryRun(client, await owner.signTransaction(await claimTx({ since: ctx.since })));
  report.expect("W7 Control: valid claim (script level)", w7.accepted, describe(w7));
  const w6 = await dryRun(client, await owner.signTransaction(await claimTx({ since: ctx.since }, tx => { tx.outputs[0].capacity = ctx.max.max + 1n; })));
  report.expect("W6 Output above max withdraw", daoReject(w6, daoDataHash, -15), describe(w6));

  report.section("COMPENSATION ARITHMETIC (main deposit)");
  const main = await claimContext(withdraw);
  const arM = decodeDaoField(main.depositHeader.dao).ar;
  const arN = decodeDaoField(main.withdrawHeader.dao).ar;
  const local = maximumWithdraw(main.capacity, daoOccupiedCapacity().shannons, arM, arN);
  const rpcMax = BigInt(await rpc("calculate_dao_maximum_withdraw", [{ tx_hash: deposit.txHash, index: "0x0" }, main.withdrawHeader.hash]));
  const remainder = (local.counted * arN) % arM;
  report.kv("Max withdraw", `${ckb(local.max)} (floor drops ${remainder} / ${arM})`);
  report.expect("A1 Integer formula = node RPC", local.max === rpcMax);

  report.section("ON-CHAIN STATE");
  const dtx = await getTransactionStatus(deposit.txHash);
  const wtx = await getTransactionStatus(withdraw.txHash);
  report.expect("O1 Deposit committed", dtx.status === "committed", `block ${dtx.blockNumber}`);
  report.expect("O2 Phase 1 committed", wtx.status === "committed", `block ${wtx.blockNumber}`);
  const wl = await getLiveCell(withdraw.txHash, withdraw.outputIndex);
  const fl = await getLiveCell(fixture.txHash, fixture.outputIndex);
  report.expect("O3 Fixture deposit untouched (live)", fl.status === "live");
  if (claim) {
    const ctx2 = await getTransactionStatus(claim.txHash);
    report.expect("O4 Phase 2 committed", ctx2.status === "committed" && wl.status !== "live");
    report.note("Accounting details: npm run verify:withdraw-final");
  } else {
    report.expect("O4 Withdrawing cell live (principal safe)", wl.status === "live", ckb(main.capacity));
    report.check("O5 Principal + compensation recovered", "PENDING", "PENDING_MATURITY - npm run withdraw-final");
  }

  report.evidence.results = { d0, d1, d2, p0, p1, p2, p3, w1, w2, w3, w4, w5, w6, w7 };
  report.evidence.phase2Target = target;
  report.evidence.compensation = { local, rpcMax, remainder };
  report.finish(FILES.finalLog);
}

main().catch(error => fail(report, FILES.finalLog, error));
