/**
 * Lesson 03 Step 02 (verify) - read-only verification of the Cluster and
 * both minted Spores against committed transactions and live cells.
 */
import { ccc } from "@ckb-ccc/core";

import { Report, fail } from "./lib/report";
import {
  ckb,
  connectDevnet,
  devnetSigner,
  findConsumingTransaction,
  getDevnetSporeScripts,
  getLiveCell,
  getTransactionStatus,
  readJson,
  toScript,
} from "./lib/devnet";
import { ACCOUNTS, ASSETS, FILES, decodeClusterData, decodeSporeData, sporeOccupiedCapacity, type AssetKey } from "./lib/spore";
import type { ClusterRecord, MintRecord } from "./02-mint";

const report = new Report("03", "02", "SPORE MINTING & OWNERSHIP (VERIFY)");

async function main() {
  const { client, identity } = await connectDevnet();
  const scripts = getDevnetSporeScripts();
  const sporeInfo = ccc.ScriptInfo.from(scripts.spore);
  const clusterInfo = ccc.ScriptInfo.from(scripts.cluster);
  const ownerLock = (await devnetSigner(client, ACCOUNTS.owner).getRecommendedAddressObj()).script;
  const transfer = readJson<{ txHash: string; sporeId: string }>(FILES.transfer);

  report.section("ENVIRONMENT");
  report.kv("Chain / tip", `${identity.chain} / ${identity.tipNumber}`);
  report.kv("Owner", `#${ACCOUNTS.owner} ${ownerLock.args}`);

  const cluster = readJson<ClusterRecord>(FILES.cluster);
  if (!report.expect("Cluster record present", !!cluster, FILES.cluster) || !cluster) {
    report.note("Run `npm run mint` first.");
    return report.finish(FILES.mintLog);
  }

  report.section("CLUSTER");
  const clusterTx = await getTransactionStatus(cluster.txHash);
  report.kv("Cluster ID", cluster.clusterId);
  report.kv("Create tx", `${cluster.txHash.slice(0, 22)}... block ${clusterTx.blockNumber ?? "-"}`);
  report.expect("Cluster tx committed", clusterTx.status === "committed", clusterTx.status);
  const clusterCell = await client.findSingletonCellByType(
    { codeHash: clusterInfo.codeHash, hashType: clusterInfo.hashType, args: cluster.clusterId },
    true
  );
  const clusterData = clusterCell ? decodeClusterData(clusterCell.outputData) : undefined;
  report.kv("Name", clusterData?.name ?? "-");
  report.expect("Cluster live & owned by owner", !!clusterCell && clusterCell.cellOutput.lock.eq(ownerLock));

  const evidence: Record<string, unknown> = { cluster: { ...cluster, status: clusterTx.status, block: clusterTx.blockNumber, live: !!clusterCell } };

  for (const key of Object.keys(ASSETS) as AssetKey[]) {
    const asset = ASSETS[key];
    const record = readJson<MintRecord>(FILES.mint(key));
    report.section(asset.label.toUpperCase());
    if (!record) {
      report.check("Mint record present", "FAIL", FILES.mint(key));
      continue;
    }

    const tx = await getTransactionStatus(record.txHash);
    report.kv("Spore ID", record.sporeId);
    report.kv("Mint tx", `${record.txHash.slice(0, 22)}... block ${tx.blockNumber ?? "-"}`);
    report.expect("Mint tx committed", tx.status === "committed", tx.status);

    // Validate the minted output exactly as committed on chain
    const output = tx.transaction.outputs[record.outputIndex];
    const data: string = tx.transaction.outputs_data[record.outputIndex];
    const type = toScript(output.type);
    const lock = toScript(output.lock);
    const decoded = decodeSporeData(data);
    const minCap = sporeOccupiedCapacity(data);

    report.kv("Owner lock args", lock.args);
    report.kv("Content", `${decoded.contentType} "${decoded.content.slice(0, 34)}..."`);
    report.kv("Capacity", `${ckb(BigInt(output.capacity))} (min ${ckb(minCap.shannons)})`);
    report.expect("Spore type script", type.codeHash === sporeInfo.codeHash && type.hashType === sporeInfo.hashType);
    report.expect("Spore ID = type args (32 B)", type.args === record.sporeId && ccc.bytesFrom(type.args).length === 32);

    // Spore ID rule: hash(first input, output index), same as Type ID
    const firstInput = ccc.CellInput.from({
      previousOutput: { txHash: tx.transaction.inputs[0].previous_output.tx_hash, index: tx.transaction.inputs[0].previous_output.index },
      since: tx.transaction.inputs[0].since,
    });
    report.expect("Spore ID = hashTypeId(input0, index)", ccc.hashTypeId(firstInput, record.outputIndex) === record.sporeId);
    report.expect("Minted to owner lock", lock.eq(ownerLock));
    report.expect(
      "Content integrity",
      decoded.content === asset.content && decoded.contentType === asset.contentType && ccc.hashCkb(data) === record.dataHash
    );
    report.expect("Cluster link", decoded.clusterId === cluster.clusterId);
    report.expect("Capacity >= occupied", BigInt(output.capacity) >= minCap.shannons);

    const live = await getLiveCell(record.txHash, record.outputIndex);
    let lifecycle = live.status === "live" ? "LIVE" : "CONSUMED";
    if (live.status === "live") {
      report.expect("Mint output live", true, "still with original owner");
    } else {
      const consumer = await findConsumingTransaction({ txHash: record.txHash, index: record.outputIndex }, lock);
      const expected = key === "lifecycle" && transfer && consumer?.txHash === transfer.txHash;
      lifecycle = consumer ? `CONSUMED by ${consumer.txHash.slice(0, 14)}...` : "CONSUMED (consumer not found)";
      report.expect(
        "Mint output consumed only by Step 03 transfer",
        !!expected,
        consumer ? `tx ${consumer.txHash.slice(0, 14)}... block ${consumer.blockNumber}` : "unknown consumer"
      );
    }
    report.kv("Live status", lifecycle);

    evidence[key] = { record, status: tx.status, block: tx.blockNumber, lifecycle, decoded, minCapacity: minCap };
  }

  report.evidence.mint = evidence;
  report.finish(FILES.mintLog);
}

main().catch(error => fail(report, FILES.mintLog, error));
