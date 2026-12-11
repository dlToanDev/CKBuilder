/**
 * Integration tests against the local Devnet. Nothing here is broadcast:
 * transactions are built with the dApp's own services, signed with a dedicated
 * Devnet key and then only dry-run (estimate_cycles), so invalid transactions
 * never reach the pool.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ccc } from "@ckb-ccc/core";

import { createDevnetClient, identifyNetwork, rawRpc, SCRIPTS } from "../src/services/client";
import { loadAccount } from "../src/services/assets";
import { groupTokens, buildTokenTransfer, KNOWN_TOKENS } from "../src/services/tokens";
import { encodeUdtAmount, decodeUdtAmount } from "../src/services/format";
import { buildMeltSpore, buildMintSpore, buildTransferSpore, listSpores } from "../src/services/spore";
import { buildClaim, buildDeposit, buildWithdrawPrepare, listDaoPositions } from "../src/services/dao";
import { devSigner } from "../scripts/node-signer";
import { describe as describeRun, dryRun } from "./lib/negative";

const RPC = process.env.CKB_RPC_URL ?? "http://127.0.0.1:8114";
const DEMO = JSON.parse(fs.readFileSync("data/demo-token-record.json", "utf8"));
let client: ccc.Client;

before(async () => {
  const net = await identifyNetwork(RPC);
  assert.ok(net.ok, `Devnet required: ${net.reason}`);
  client = await createDevnetClient(RPC);
});

async function liveTokenSupply(args: string) {
  const type = ccc.Script.from({ codeHash: SCRIPTS.xudt().codeHash, hashType: SCRIPTS.xudt().hashType, args });
  let total = 0n;
  for await (const c of client.findCells({ script: type, scriptType: "type", scriptSearchMode: "exact", withData: true })) total += decodeUdtAmount(c.outputData);
  return total;
}

test("network identity is the local ckb_dev chain", async () => {
  const net = await identifyNetwork(RPC);
  assert.equal(net.chain, "ckb_dev");
  assert.notEqual(net.genesisHash, "0x92b197aa1fba0f63633922c61c92375c9c074a93e85963554f5499fe1450d0e5");
});

test("DEMO supply is conserved across all live cells", async () => {
  assert.equal(await liveTokenSupply(DEMO.args), BigInt(DEMO.rawSupply));
});

test("account #8 dashboard: balance split and DEMO token present", async () => {
  const signer = devSigner(client, 8);
  const s = await loadAccount(client, (await signer.getRecommendedAddressObj()).script);
  assert.equal(s.spendable + s.inAssets, s.total);
  assert.ok(s.occupied <= s.total);
  const demo = groupTokens(s.cells).find(t => t.typeHash === DEMO.typeHash);
  assert.ok(demo && demo.amount > 0n && demo.meta?.symbol === "DEMO");
});

// #5 received 25 DEMO through the dApp UI (data/ui-transfer-record.json) and is NOT
// the DEMO owner, so xUDT conservation applies (the owner #8 may mint by design).
async function demoTransferFrom5(amount: bigint) {
  const signer = devSigner(client, 5);
  const s = await loadAccount(client, (await signer.getRecommendedAddressObj()).script);
  const demo = groupTokens(s.cells).find(t => t.typeHash === DEMO.typeHash);
  assert.ok(demo, "run `npm run test:smoke -- --ui-transfer` once so #5 holds DEMO");
  const to = (await devSigner(client, 8).getRecommendedAddressObj()).script;
  return { signer, p: await buildTokenTransfer(signer, demo, to, amount) };
}
const xudtHash = SCRIPTS.xudt().codeHash;
const isXudtReject = (r: Awaited<ReturnType<typeof dryRun>>, source: string, code: number) =>
  !r.accepted && r.kind === "script" && r.source === source && r.errorCode === code && r.scriptCodeHash === xudtHash;

test("control: valid non-owner DEMO transfer passes script verification (not sent)", async () => {
  const { signer, p } = await demoTransferFrom5(100_000_000n);
  assert.ok(p.fee > 0n && p.fee < 100_000n, `fee ${p.fee}`);
  assert.equal(p.change, ccc.fixedPointFrom(24));
  const r = await dryRun(client, await signer.signTransaction(p.tx));
  assert.ok(r.accepted, describeRun(r));
});

test("inflated non-owner transfer (outputs > inputs) is rejected by xUDT (-52 amount)", async () => {
  const { signer, p } = await demoTransferFrom5(100_000_000n);
  p.tx.outputsData[0] = encodeUdtAmount(decodeUdtAmount(p.tx.outputsData[0]) + 1n);
  const r = await dryRun(client, await signer.signTransaction(p.tx));
  assert.ok(isXudtReject(r, "Inputs[0].Type", -52), describeRun(r));
});

test("dApp transfer builder refuses amounts above balance before signing", async () => {
  await assert.rejects(demoTransferFrom5(ccc.fixedPointFrom(26)), /exceeds balance/);
});

test("unauthorized DEMO mint by a non-owner is rejected by xUDT (-52 amount)", async () => {
  const attacker = devSigner(client, 5);
  const lock = (await attacker.getRecommendedAddressObj()).script;
  const type = ccc.Script.from({ codeHash: xudtHash, hashType: SCRIPTS.xudt().hashType, args: DEMO.args });
  const tx = ccc.Transaction.from({ outputs: [{ lock, type }], outputsData: [encodeUdtAmount(1_000_000n)] });
  await tx.addCellDepInfos(client, SCRIPTS.xudt().cellDeps);
  await tx.completeInputsByCapacity(attacker);
  await tx.completeFeeBy(attacker);
  const r = await dryRun(client, await attacker.signTransaction(tx));
  assert.ok(isXudtReject(r, "Outputs[0].Type", -52), describeRun(r));
});

test("UI transfer record is committed on chain", async () => {
  const ui = JSON.parse(fs.readFileSync("data/ui-transfer-record.json", "utf8"));
  const r = await rawRpc<{ tx_status: { status: string } }>(RPC, "get_transaction", [ui.txHash]);
  assert.equal(r.tx_status.status, "committed");
});

test("Lesson 01 (sUDT) and 02 (xUDT) tokens untouched: live supply = minted supply", async () => {
  for (const f of ["../01_advanced_sudt/data/mint-record.json", "../02_xudt_token/data/mint-record.json"]) {
    const rec = JSON.parse(fs.readFileSync(f, "utf8"));
    const type = ccc.Script.from({ codeHash: rec.codeHash, hashType: rec.hashType, args: rec.args });
    assert.equal(type.hash(), rec.typeHash);
    assert.ok(KNOWN_TOKENS[rec.typeHash], `${f} registered read-only`);
    let total = 0n;
    for await (const c of client.findCells({ script: type, scriptType: "type", scriptSearchMode: "exact", withData: true })) total += decodeUdtAmount(c.outputData);
    assert.equal(total, BigInt(rec.amount), f);
  }
});

test("Spore Genesis Pass (Lesson 03) is decoded for #5", async () => {
  const spores = await listSpores(client, (await devSigner(client, 5).getRecommendedAddressObj()).script);
  const g = spores.find(s => s.id === "0x6d7e55495b76345e78c819388ef46465697bde2b03641370d65129ab98b8b709");
  assert.ok(g, "Genesis Pass must be live with #5");
  assert.equal(g.contentType, "text/plain");
  assert.match(new TextDecoder().decode(g.contentBytes), /CKBuilder Genesis Pass/);
});

test("DAO positions for #7: compensation and maturity derived from headers", async () => {
  const positions = await listDaoPositions(client, RPC, (await devSigner(client, 7).getRecommendedAddressObj()).script);
  const deposited = positions.filter(p => p.state === "DEPOSITED");
  assert.ok(deposited.length >= 1, "fixture deposit stays deposited");
  for (const p of positions) {
    assert.equal(p.maxWithdraw - p.capacity, p.compensation);
    if (p.state === "WITHDRAWING") {
      const r = await rawRpc<string>(RPC, "calculate_dao_maximum_withdraw", [
        { tx_hash: p.cell.outPoint.txHash, index: "0x" + p.cell.outPoint.index.toString(16) }, p.withdrawHeader!.hash,
      ]).catch(() => undefined);
      if (r) assert.equal(BigInt(r), p.maxWithdraw, "matches node RPC");
      assert.equal(typeof p.mature, "boolean");
    }
  }
});

// ---- UI builders: built and signed exactly as the dApp does, then dry-run only ----
const GENESIS_ID = "0x6d7e55495b76345e78c819388ef46465697bde2b03641370d65129ab98b8b709";

test("UI Spore builders: mint (#6), transfer + melt of Genesis Pass (#5) pass script verification (not sent)", async () => {
  const s6 = devSigner(client, 6);
  const mint = await buildMintSpore(s6, "text/plain", "dry-run only");
  const r1 = await dryRun(client, await s6.signTransaction(mint.tx));
  assert.ok(r1.accepted, `mint: ${describeRun(r1)}`);

  const s5 = devSigner(client, 5);
  const to = (await s6.getRecommendedAddressObj()).script;
  const r2 = await dryRun(client, await s5.signTransaction(await buildTransferSpore(s5, GENESIS_ID, to)));
  assert.ok(r2.accepted, `transfer: ${describeRun(r2)}`);
  const r3 = await dryRun(client, await s5.signTransaction(await buildMeltSpore(s5, GENESIS_ID)));
  assert.ok(r3.accepted, `melt: ${describeRun(r3)}`);

  const still = await listSpores(client, (await s5.getRecommendedAddressObj()).script);
  assert.ok(still.some(x => x.id === GENESIS_ID), "Genesis Pass untouched");
});

test("UI DAO builders: deposit + phase 1 pass verification; immature claim is refused before signing", async () => {
  const s7 = devSigner(client, 7);
  const r1 = await dryRun(client, await s7.signTransaction(await buildDeposit(s7, ccc.fixedPointFrom(150))));
  assert.ok(r1.accepted, `deposit: ${describeRun(r1)}`);
  await assert.rejects(buildDeposit(s7, ccc.fixedPointFrom(101)), /102 CKB/);

  const positions = await listDaoPositions(client, RPC, (await s7.getRecommendedAddressObj()).script);
  const deposited = positions.find(p => p.state === "DEPOSITED")!;
  const r2 = await dryRun(client, await s7.signTransaction(await buildWithdrawPrepare(s7, deposited)));
  assert.ok(r2.accepted, `phase 1: ${describeRun(r2)}`);

  const immature = positions.find(p => p.state === "WITHDRAWING" && !p.mature);
  assert.ok(immature, "security fixture withdrawing cell expected (Lesson 04 npm run security-fixture)");
  await assert.rejects(buildClaim(s7, immature), /PENDING_MATURITY/);
  // Script-level check of the claim the UI would build once mature (maturity itself is a pool rule)
  const r3 = await dryRun(client, await s7.signTransaction(await buildClaim(s7, { ...immature, mature: true })));
  assert.ok(r3.accepted, `claim (script level): ${describeRun(r3)}`);
});
