/**
 * Lesson 03 Step 05 - security tests and final state verification.
 *
 * Three evidence classes are kept separate in the output:
 *   CLIENT    - local encoding checks (prove nothing about contract security)
 *   SCRIPT    - signed transactions run by the node's verifier through
 *               estimate_cycles; NOT broadcast
 *   ON-CHAIN  - queries of committed transactions and live cells
 * Every negative test has a valid control built the same way, so a rejection
 * can be attributed to the property under test.
 */
import { ccc } from "@ckb-ccc/core";
import { findSpores, meltSpore, transferSpore } from "@ckb-ccc/spore";
import { assembleCreateSporeAction, prepareSporeTransaction } from "@ckb-ccc/spore/advanced";

import { Report, fail } from "./lib/report";
import {
  connectDevnet,
  devnetSigner,
  getDevnetSporeScripts,
  getLiveCell,
  loadDevnetKey,
  readJson,
  type DevnetSecp256k1Signer,
} from "./lib/devnet";
import { describe, dryRun, forgeLockSignature, type DryRun } from "./lib/negative";
import { ACCOUNTS, ASSETS, FILES, decodeSporeData, encodeSporeData } from "./lib/spore";
import type { ClusterRecord, MintRecord } from "./02-mint";
import type { MeltRecord } from "./04-melt";

const report = new Report("03", "05", "SPORE SECURITY & FINAL VERIFICATION");
const results: Record<string, unknown> = {};

// A negative test passes only when the expected script rejects with the
// expected error code; any other failure (missing dep, fee, etc.) is a FAIL.
function rejectedByType(r: DryRun, codeHash: string, code: number) {
  return !r.accepted && r.kind === "script" && /\.Type$/.test(r.source ?? "") && r.scriptCodeHash === codeHash && r.errorCode === code;
}

function rejectedByLock(r: DryRun, index: bigint, code: number) {
  return !r.accepted && r.kind === "script" && r.source === `Inputs[${index}].Lock` && r.errorCode === code;
}

async function main() {
  const { client, identity } = await connectDevnet();
  const scripts = getDevnetSporeScripts();
  const sporeInfo = ccc.ScriptInfo.from(scripts.spore);
  const owner = devnetSigner(client, ACCOUNTS.owner);
  const attacker = devnetSigner(client, ACCOUNTS.recipient);
  const ownerLock = (await owner.getRecommendedAddressObj()).script;
  const attackerLock = (await attacker.getRecommendedAddressObj()).script;
  const secp = await client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);

  const genesis = readJson<MintRecord>(FILES.mint("genesis"));
  const lifecycle = readJson<MintRecord>(FILES.mint("lifecycle"));
  const cluster = readJson<ClusterRecord>(FILES.cluster);
  const melt = readJson<MeltRecord>(FILES.melt);
  if (!genesis || !lifecycle || !cluster || !melt) {
    throw new Error("Steps 02-04 records are required (npm run mint, transfer, melt)");
  }

  report.section("ENVIRONMENT");
  report.kv("Chain / tip", `${identity.chain} / ${identity.tipNumber}`);
  report.kv("Owner / attacker", `#${ACCOUNTS.owner} / #${ACCOUNTS.recipient}`);
  report.kv("Broadcast", "none (estimate_cycles dry runs)");

  // ---------------- CLIENT ----------------
  report.section("CLIENT-SIDE (not contract security)");
  const good = encodeSporeData({ contentType: "text/plain", content: "ok", clusterId: cluster.clusterId });
  report.expect("C1 Valid SporeData encodes/decodes", decodeSporeData(good).content === "ok");
  let malformedCaught = false;
  try { decodeSporeData(good.slice(0, -6)); } catch { malformedCaught = true; }
  report.expect("C2 Malformed molecule caught locally", malformedCaught);

  // ---------------- SCRIPT ----------------
  report.section("SCRIPT VALIDATION (estimate_cycles, not broadcast)");

  // Helper: build a create-Spore tx with arbitrary raw data, signed by owner.
  async function createWithData(dataHex: ccc.Hex) {
    const tx = ccc.Transaction.from({});
    await tx.completeInputsAtLeastOne(owner);
    const id = ccc.hashTypeId(tx.inputs[0], 0);
    tx.addOutput({ lock: ownerLock, type: { codeHash: sporeInfo.codeHash, hashType: sporeInfo.hashType, args: id } }, dataHex);
    await tx.addCellDepInfos(client, sporeInfo.cellDeps);
    const prepared = await prepareSporeTransaction(owner, tx, [assembleCreateSporeAction(tx.outputs[0], dataHex)]);
    await prepared.completeFeeBy(owner);
    return owner.signTransaction(prepared);
  }

  const validPublic = encodeSporeData({ contentType: "text/plain", content: "control" });
  const t1c = await dryRun(client, await createWithData(validPublic));
  report.expect("S0 Control: valid public Spore creation", t1c.accepted, describe(t1c));
  const t1 = await dryRun(client, await createWithData(validPublic.slice(0, -4) as ccc.Hex));
  report.expect("S1 Invalid SporeData molecule rejected", rejectedByType(t1, sporeInfo.codeHash, 62), describe(t1));
  results.invalidMolecule = { control: t1c, test: t1 };

  // Helper: Genesis transfer built by `builder`, optionally mutated.
  async function genesisTransfer(builder: DevnetSecp256k1Signer, to: ccc.Script, mutate?: (tx: ccc.Transaction, i: number) => void) {
    const { tx } = await transferSpore({ signer: builder, id: genesis!.sporeId, to, scripts: [scripts.spore] });
    await tx.addCellDepInfos(client, secp.cellDeps);
    await tx.completeFeeBy(builder);
    const i = tx.outputs.findIndex(o => o.type?.args === genesis!.sporeId);
    mutate?.(tx, i);
    return tx;
  }

  const ctrl = await dryRun(client, await owner.signTransaction(await genesisTransfer(owner, ownerLock)));
  report.expect("S2 Control: owner self-transfer of Genesis", ctrl.accepted, describe(ctrl));

  const unauthorized = await genesisTransfer(attacker, attackerLock);
  await forgeLockSignature(unauthorized, client, ownerLock, loadDevnetKey(ACCOUNTS.recipient));
  const t3 = await dryRun(client, await attacker.signTransaction(unauthorized));
  report.expect("S3 Unauthorized transfer (wrong key)", rejectedByLock(t3, 0n, -31), describe(t3));

  const { tx: meltTx } = await meltSpore({ signer: attacker, id: genesis.sporeId, scripts: [scripts.spore] });
  await meltTx.addCellDepInfos(client, secp.cellDeps);
  await meltTx.completeFeeBy(attacker);
  await forgeLockSignature(meltTx, client, ownerLock, loadDevnetKey(ACCOUNTS.recipient));
  const t4 = await dryRun(client, await attacker.signTransaction(meltTx));
  report.expect("S4 Unauthorized melt (wrong key)", rejectedByLock(t4, 0n, -31), describe(t4));

  const modified = await genesisTransfer(owner, ownerLock, (tx, i) => {
    tx.outputsData[i] = encodeSporeData({ contentType: "text/plain", content: "TAMPERED CONTENT", clusterId: cluster.clusterId });
  });
  const t5 = await dryRun(client, await owner.signTransaction(modified));
  report.expect("S5 Content modification rejected", rejectedByType(t5, sporeInfo.codeHash, 61), describe(t5));

  const forgedId = ccc.hashCkb(ccc.bytesFrom("forged-spore-id", "utf8"));
  const reId = await genesisTransfer(owner, ownerLock, (tx, i) => {
    tx.outputs[i].type!.args = forgedId;
  });
  const t6 = await dryRun(client, await owner.signTransaction(reId));
  report.expect("S6 Spore ID manipulation rejected", rejectedByType(t6, sporeInfo.codeHash, 63), describe(t6));

  // Consumed-cell reuse: spend the out point that the melt already consumed.
  const reuse = ccc.Transaction.from({
    inputs: [{ previousOutput: melt.meltedOutPoint }],
    outputs: [{ lock: attackerLock, capacity: ccc.fixedPointFrom(200) }],
    outputsData: ["0x"],
    cellDeps: [...sporeInfo.cellDeps.map(d => d.cellDep), ...secp.cellDeps.map(d => d.cellDep)],
    witnesses: ["0x"],
  });
  const t7 = await dryRun(client, reuse);
  report.expect("S7 Consumed cell reuse (node resolve)", !t7.accepted && t7.kind === "resolve", describe(t7));
  results.script = { ctrl, t3, t4, t5, t6, t7 };

  // ---------------- ON-CHAIN ----------------
  report.section("ON-CHAIN STATE");
  const g = await getLiveCell(genesis.txHash, genesis.outputIndex);
  report.expect(
    "O1 Genesis Pass live, owned by #5, content intact",
    g.status === "live" && g.cell.output.lock.args === ownerLock.args && decodeSporeData(g.cell.data.content).content === ASSETS.genesis.content
  );
  const l = await client.findSingletonCellByType({ ...sporeInfo, args: lifecycle.sporeId }, true);
  report.expect("O2 Lifecycle Pass melted (no live cell)", !l);
  const c = await client.findSingletonCellByType({ ...ccc.ScriptInfo.from(scripts.cluster), args: cluster.clusterId }, true);
  report.expect("O3 Cluster live, owned by #5", !!c && c.cellOutput.lock.eq(ownerLock));

  const ownerSpores: string[] = [];
  for await (const s of findSpores({ client, lock: ownerLock, scriptInfos: [scripts.spore] })) ownerSpores.push(s.cell.cellOutput.type!.args);
  const attackerSpores: string[] = [];
  for await (const s of findSpores({ client, lock: attackerLock, scriptInfos: [scripts.spore] })) attackerSpores.push(s.cell.cellOutput.type!.args);
  report.kv("Live Spores #5 / #6", `${ownerSpores.length} / ${attackerSpores.length}`);
  report.expect("O4 Exactly the preserved Spore remains", ownerSpores.length === 1 && ownerSpores[0] === genesis.sporeId && attackerSpores.length === 0);

  report.evidence.results = results;
  report.evidence.finalState = { genesisLive: g.status, ownerSpores, attackerSpores, clusterLive: !!c };
  report.finish(FILES.final);
}

main().catch(error => fail(report, FILES.final, error));
