/**
 * Lesson 03 Step 02 (action) - create the Cluster and mint two Spores.
 * Broadcasts transactions. Idempotent: existing records are verified instead
 * of re-minted, and an on-chain duplicate scan blocks accidental re-creation.
 */
import { ccc } from "@ckb-ccc/core";
import { createSpore, createSporeCluster, findSporeClusters, findSpores } from "@ckb-ccc/spore";
import { assembleTransferClusterAction, injectCobuild } from "@ckb-ccc/spore/advanced";

import { Report, fail } from "./lib/report";
import {
  capacityFlow,
  ckb,
  connectDevnet,
  devnetSigner,
  findOutputIndexByTypeArgs,
  getDevnetSporeScripts,
  readJson,
  waitForCommit,
  writeJson,
} from "./lib/devnet";
import { ACCOUNTS, ASSETS, CLUSTER, FILES, type AssetKey } from "./lib/spore";

export type ClusterRecord = {
  clusterId: string;
  txHash: string;
  outputIndex: number;
  ownerAccount: number;
  ownerLockArgs: string;
  capacity: string;
  fee: string;
};

export type MintRecord = {
  asset: AssetKey;
  label: string;
  sporeId: string;
  clusterId: string;
  txHash: string;
  outputIndex: number;
  ownerAccount: number;
  ownerLockArgs: string;
  contentType: string;
  content: string;
  dataHash: string;
  capacity: string;
  fee: string;
};

const report = new Report("03", "02", "SPORE MINTING (ACTION)");
const LOG = "data/logs/02-mint-action.json";

async function main() {
  const { client } = await connectDevnet();
  const scripts = getDevnetSporeScripts();
  const signer = devnetSigner(client, ACCOUNTS.owner);
  const ownerLock = (await signer.getRecommendedAddressObj()).script;

  report.section("CONFIGURATION");
  report.kv("Owner account", `#${ACCOUNTS.owner} ${ownerLock.args}`);

  let sent = 0;
  // ---- Cluster ----
  let cluster = readJson<ClusterRecord>(FILES.cluster);
  if (cluster) {
    report.kv("Cluster", `${cluster.clusterId} (existing record)`);
  } else {
    for await (const found of findSporeClusters({ client, lock: ownerLock, scriptInfos: [scripts.cluster] })) {
      if (found.clusterData.name === CLUSTER.name) {
        throw new Error(`Cluster "${CLUSTER.name}" already live (${found.cell.cellOutput.type?.args}) but ${FILES.cluster} is missing. Restore the record instead of re-creating.`);
      }
    }

    const { tx, id } = await createSporeCluster({ signer, data: CLUSTER, scriptInfo: scripts.cluster });
    await tx.completeFeeBy(signer);
    const outputIndex = findOutputIndexByTypeArgs(tx, id);
    const flow = await capacityFlow(tx, client);
    const txHash = await signer.sendTransaction(tx);
    cluster = {
      clusterId: id,
      txHash,
      outputIndex,
      ownerAccount: ACCOUNTS.owner,
      ownerLockArgs: ownerLock.args,
      capacity: tx.outputs[outputIndex].capacity.toString(),
      fee: flow.fee.toString(),
    };
    writeJson(FILES.cluster, cluster);
    sent++;
    report.section("TRANSACTION");
    report.kv("Cluster tx", txHash);
    report.kv("Cluster ID", id);
    const commit = await waitForCommit(txHash);
    report.expect("Cluster tx committed", commit.status === "committed");
  }

  // ---- Spores ----
  for (const key of Object.keys(ASSETS) as AssetKey[]) {
    const asset = ASSETS[key];
    const existing = readJson<MintRecord>(FILES.mint(key));
    if (existing) {
      report.kv(asset.label, `${existing.sporeId} (existing record)`);
      continue;
    }

    for await (const found of findSpores({ client, lock: ownerLock, scriptInfos: [scripts.spore] })) {
      if (ccc.bytesTo(found.sporeData.content, "utf8") === asset.content) {
        throw new Error(`Spore "${asset.label}" already live (${found.cell.cellOutput.type?.args}) but ${FILES.mint(key)} is missing.`);
      }
    }

    const clusterInfo = ccc.ScriptInfo.from(scripts.cluster);
    const clusterCell = await client.findSingletonCellByType(
      { codeHash: clusterInfo.codeHash, hashType: clusterInfo.hashType, args: cluster.clusterId },
      true
    );
    if (!clusterCell) throw new Error(`Cluster ${cluster.clusterId} not live`);
    if (!clusterCell.cellOutput.lock.eq(ownerLock)) throw new Error("Owner does not control the Cluster");

    // Cluster mode "clusterCell": spend and recreate the Cluster cell to prove
    // Cluster ownership, and expose it as a cell dep to the Spore contract.
    // Done by hand because the SDK's Cluster lookup only knows Testnet/Mainnet.
    const base = ccc.Transaction.from({});
    base.addInput(clusterCell);
    base.addOutput(clusterCell.cellOutput, clusterCell.outputData);
    await base.addCellDepInfos(client, clusterInfo.cellDeps);
    base.addCellDeps({ outPoint: clusterCell.outPoint, depType: "code" });
    injectCobuild(base, [assembleTransferClusterAction(clusterCell.cellOutput, base.outputs[0])]);

    const { tx, id } = await createSpore({
      signer,
      tx: base,
      data: {
        contentType: asset.contentType,
        content: ccc.bytesFrom(asset.content, "utf8"),
        clusterId: cluster.clusterId,
      },
      clusterMode: "skip",
      scriptInfo: scripts.spore,
    });
    await tx.completeFeeBy(signer);

    const outputIndex = findOutputIndexByTypeArgs(tx, id);
    const flow = await capacityFlow(tx, client);
    const txHash = await signer.sendTransaction(tx);
    const record: MintRecord = {
      asset: key,
      label: asset.label,
      sporeId: id,
      clusterId: cluster.clusterId,
      txHash,
      outputIndex,
      ownerAccount: ACCOUNTS.owner,
      ownerLockArgs: ownerLock.args,
      contentType: asset.contentType,
      content: asset.content,
      dataHash: ccc.hashCkb(tx.outputsData[outputIndex]),
      capacity: tx.outputs[outputIndex].capacity.toString(),
      fee: flow.fee.toString(),
    };
    writeJson(FILES.mint(key), record);
    sent++;

    report.section("TRANSACTION");
    report.kv(asset.label, id);
    report.kv("Tx hash", txHash);
    report.kv("Spore capacity", ckb(tx.outputs[outputIndex].capacity));
    report.kv("Fee", ckb(flow.fee));
    const commit = await waitForCommit(txHash);
    report.expect(`${asset.label} committed`, commit.status === "committed");
  }

  report.section("VALIDATION");
  if (sent === 0) report.check("Cluster and Spores already minted", "SKIPPED", "no new transaction sent");
  report.note("Run `npm run verify:mint` for the full read-only on-chain verification.");
  report.finish(LOG);
}

main().catch(error => fail(report, LOG, error));
