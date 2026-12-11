/**
 * Lesson 03 Step 01 - environment, contracts, encoding and capacity.
 * Read-only: no transaction is built or sent.
 */
import fs from "node:fs";
import { ccc } from "@ckb-ccc/core";

import { Report, fail } from "./lib/report";
import { ckb, connectDevnet, devnetSigner, getDevnetSporeScripts, getLiveCell, RPC_URL } from "./lib/devnet";
import {
  ACCOUNTS,
  ASSETS,
  CLUSTER,
  FILES,
  decodeClusterData,
  decodeSporeData,
  encodeClusterData,
  encodeSporeData,
  occupiedCapacity,
  sporeOccupiedCapacity,
} from "./lib/spore";

const pkgVersion = (name: string) =>
  JSON.parse(fs.readFileSync(`node_modules/${name}/package.json`, "utf8"));

const report = new Report("03", "01", "SPORE ENVIRONMENT SETUP & CONFIGURATION");

async function main() {
  const core = pkgVersion("@ckb-ccc/core");
  const spore = pkgVersion("@ckb-ccc/spore");
  const npmAgent = process.env.npm_config_user_agent?.match(/npm\/(\S+)/)?.[1] ?? "n/a (run via npm)";

  report.section("ENVIRONMENT");
  report.kv("Node.js", process.version);
  report.kv("npm", npmAgent);
  report.kv("@ckb-ccc/core", core.version);
  report.kv("@ckb-ccc/spore", spore.version);
  const requiredCore = spore.dependencies?.["@ckb-ccc/core"];
  report.expect("SDK compatibility", requiredCore === core.version, `spore requires core ${requiredCore}`);

  const { client, identity } = await connectDevnet();
  report.kv("RPC", RPC_URL);
  report.kv("CKB node", identity.nodeVersion);
  report.kv("Chain", identity.chain);
  report.kv("Genesis", identity.genesisHash.slice(0, 18) + "...");
  report.kv("Tip block / epoch", `${identity.tipNumber} / ${identity.epoch}`);
  report.expect("Local Devnet identity", identity.chain === "ckb_dev", "not mainnet/testnet genesis");

  const owner = devnetSigner(client, ACCOUNTS.owner);
  const recipient = devnetSigner(client, ACCOUNTS.recipient);
  const ownerBalance = await owner.getBalance();
  const recipientBalance = await recipient.getBalance();
  report.kv(`Owner #${ACCOUNTS.owner}`, ckb(ownerBalance));
  report.kv(`Recipient #${ACCOUNTS.recipient}`, ckb(recipientBalance));
  report.expect("Dev accounts funded", ownerBalance > ccc.fixedPointFrom(2000) && recipientBalance > ccc.fixedPointFrom(500));

  report.section("CONFIGURATION");
  const scripts = getDevnetSporeScripts();
  const contracts: Record<string, unknown> = {};
  for (const [name, info] of [["Spore", scripts.spore], ["Cluster", scripts.cluster]] as const) {
    const si = ccc.ScriptInfo.from(info);
    const { outPoint, depType } = si.cellDeps[0].cellDep;
    const live = await getLiveCell(outPoint.txHash, Number(outPoint.index));
    const dataHash = live.status === "live" ? ccc.hashCkb(live.cell.data.content) : undefined;
    const size = live.status === "live" ? (live.cell.data.content.length - 2) / 2 : 0;

    report.kv(`${name} code hash`, si.codeHash.slice(0, 18) + "...");
    report.kv(`${name} hash type`, si.hashType);
    report.kv(`${name} cell dep`, `${outPoint.txHash.slice(0, 12)}...:${Number(outPoint.index)} (${depType}, ${size} B)`);
    report.expect(`${name} cell dep live`, live.status === "live");
    report.expect(`${name} code hash = blake2b(binary)`, dataHash === si.codeHash && si.hashType === "data2");
    contracts[name] = { codeHash: si.codeHash, hashType: si.hashType, cellDep: outPoint, binaryBytes: size };
  }

  report.section("ENCODING");
  const sampleClusterId = ccc.hashCkb(ccc.bytesFrom("sample-cluster", "utf8"));
  const asset = ASSETS.genesis;
  const encoded = encodeSporeData({ contentType: asset.contentType, content: asset.content, clusterId: sampleClusterId });
  const decoded = decodeSporeData(encoded);
  report.kv("Content type", asset.contentType);
  report.kv("Content", asset.content.slice(0, 40) + "...");
  report.kv("SporeData size", `${(encoded.length - 2) / 2} bytes`);
  report.kv("SporeData head", encoded.slice(0, 42) + "...");
  report.expect(
    "SporeData round trip",
    decoded.contentType === asset.contentType && decoded.content === asset.content && decoded.clusterId === sampleClusterId
  );
  report.expect("Public Spore (no Cluster) round trip", decodeSporeData(encodeSporeData({ contentType: "text/plain", content: "x" })).clusterId === undefined);
  const clusterHex = encodeClusterData();
  const clusterBack = decodeClusterData(clusterHex);
  report.expect("ClusterData round trip", clusterBack.name === CLUSTER.name && clusterBack.description === CLUSTER.description, `${(clusterHex.length - 2) / 2} bytes`);

  const invalid: [string, ccc.Hex][] = [
    ["empty bytes", "0x"],
    ["truncated table", encoded.slice(0, encoded.length - 8) as ccc.Hex],
    ["wrong total size", ("0xffff0000" + encoded.slice(10)) as ccc.Hex],
    ["2-field table", ("0x" + "0c000000" + "0c000000" + "0c000000") as ccc.Hex],
  ];
  let rejected = 0;
  for (const [, hex] of invalid) {
    try { decodeSporeData(hex); } catch { rejected++; }
  }
  let badMime = false;
  try { encodeSporeData({ contentType: "not a mime", content: "x" }); } catch { badMime = true; }
  report.expect("Invalid encodings rejected", rejected === invalid.length && badMime, `${rejected}/${invalid.length} malformed + bad MIME`);

  report.section("CAPACITY");
  const sporeCap = sporeOccupiedCapacity(encoded);
  const clusterCap = occupiedCapacity(20, 32, (clusterHex.length - 2) / 2);
  // Cross-check with CCC's own occupied-size calculation
  const ownerLock = (await owner.getRecommendedAddressObj()).script;
  const cccSpore = ccc.CellOutput.from(
    { lock: ownerLock, type: { ...ccc.ScriptInfo.from(scripts.spore), args: sampleClusterId } },
    encoded
  );
  report.kv("Spore cell", `8 + lock 53 + type 65 + data ${(encoded.length - 2) / 2} = ${sporeCap.bytes} B`);
  report.kv("Spore min capacity", ckb(sporeCap.shannons));
  report.kv("Cluster min capacity", `${ckb(clusterCap.shannons)} (${clusterCap.bytes} B)`);
  report.expect("Capacity matches CCC", cccSpore.capacity === sporeCap.shannons, `CCC ${ckb(cccSpore.capacity)}`);

  report.evidence.environment = { node: process.version, npm: npmAgent, core: core.version, spore: spore.version };
  report.evidence.identity = identity;
  report.evidence.contracts = contracts;
  report.evidence.encoding = { sporeDataHex: encoded, clusterDataHex: clusterHex, decoded };
  report.evidence.capacity = { spore: sporeCap, cluster: clusterCap };
  report.finish(FILES.setup);
}

main().catch(error => fail(report, FILES.setup, error));
