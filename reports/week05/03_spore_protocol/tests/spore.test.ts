// Offline unit tests (mock data only; no RPC, no transactions).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ccc } from "@ckb-ccc/core";

import {
  ASSETS,
  CLUSTER,
  assertMoleculeTable,
  decodeClusterData,
  decodeSporeData,
  encodeClusterData,
  encodeSporeData,
  isValidContentType,
  occupiedCapacity,
  sporeOccupiedCapacity,
} from "../src/lib/spore";
import { getDevnetSporeScripts } from "../src/lib/devnet";
import { describe, dryRun } from "../src/lib/negative";
import { Report } from "../src/lib/report";

const CLUSTER_ID = ("0x" + "ab".repeat(32)) as ccc.Hex;

test("SporeData round trip keeps every field", () => {
  for (const asset of Object.values(ASSETS)) {
    const d = decodeSporeData(encodeSporeData({ contentType: asset.contentType, content: asset.content, clusterId: CLUSTER_ID }));
    assert.equal(d.contentType, asset.contentType);
    assert.equal(d.content, asset.content);
    assert.equal(d.clusterId, CLUSTER_ID);
  }
});

test("SporeData layout: 3-field molecule table with 16-byte header", () => {
  const bytes = ccc.bytesFrom(encodeSporeData({ contentType: "text/plain", content: "hi" }));
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  assert.equal(view.getUint32(0, true), bytes.length);
  assert.equal(view.getUint32(4, true), 16); // 4 + 3 offsets * 4
  // content_type Bytes = u32 length + "text/plain"
  assert.equal(view.getUint32(16, true), 10);
  // cluster_id None -> zero-length last field
  assert.equal(view.getUint32(12, true), bytes.length);
});

test("Public Spore has no cluster", () => {
  assert.equal(decodeSporeData(encodeSporeData({ contentType: "text/plain", content: "x" })).clusterId, undefined);
});

test("Malformed molecule is rejected", () => {
  const good = encodeSporeData({ contentType: "text/plain", content: "hello", clusterId: CLUSTER_ID });
  const cases = ["0x", "0x0000", good.slice(0, -2), "0xffffffff" + good.slice(10), "0x0c0000000c0000000c000000"];
  for (const c of cases) assert.throws(() => decodeSporeData(c as ccc.Hex), c);
  assert.throws(() => assertMoleculeTable(ccc.bytesFrom("0x0c000000090000000c000000"), undefined, "t"), /offset/);
});

test("Invalid inputs rejected before encoding", () => {
  assert.throws(() => encodeSporeData({ contentType: "plain text", content: "x" }), /MIME/);
  assert.throws(() => encodeSporeData({ contentType: "text/plain", content: "x", clusterId: "0x1234" }), /32 bytes/);
  assert.ok(isValidContentType("text/plain;charset=utf-8"));
  assert.ok(!isValidContentType("text"));
});

test("ClusterData round trip", () => {
  const d = decodeClusterData(encodeClusterData());
  assert.equal(d.name, CLUSTER.name);
  assert.equal(d.description, CLUSTER.description);
});

test("Occupied capacity formula matches CCC", () => {
  const data = encodeSporeData({ contentType: "text/plain", content: "capacity", clusterId: CLUSTER_ID });
  const lock = ccc.Script.from({ codeHash: "0x" + "11".repeat(32), hashType: "type", args: "0x" + "22".repeat(20) });
  const type = ccc.Script.from({ codeHash: "0x" + "33".repeat(32), hashType: "data2", args: CLUSTER_ID });
  const expected = ccc.CellOutput.from({ lock, type }, data).capacity;
  assert.equal(sporeOccupiedCapacity(data).shannons, expected);
  assert.equal(occupiedCapacity(20, undefined, 0).bytes, 61); // plain secp256k1 cell
});

test("Devnet scripts load with cobuild enabled and data2 hash type", () => {
  const { spore, cluster } = getDevnetSporeScripts();
  assert.equal(spore.hashType, "data2");
  assert.equal(cluster.cobuild, true);
  assert.throws(() => getDevnetSporeScripts({ devnet: {} }), /offckb system-scripts/);
});

test("dryRun parses node script errors into source and code", async () => {
  const fakeClient = {
    estimateCycles: async () => {
      throw new Error(
        "Client request error TransactionFailedToVerify: Script(TransactionScriptError { source: Inputs[0].Type, cause: ValidationFailure: see error code 61 on page https://nervosnetwork.github.io/ckb-script-error-codes/by-data-hash/" +
          "7e".repeat(32) + ".html#61 })"
      );
    },
  } as unknown as ccc.Client;
  const r = await dryRun(fakeClient, {});
  assert.equal(r.accepted, false);
  assert.ok(!r.accepted && r.kind === "script" && r.errorCode === 61 && r.source === "Inputs[0].Type");
  assert.match(describe(r), /ModifySporePermanentField/);
});

test("Report status: FAIL dominates, PENDING beats PASS", () => {
  const log = console.log;
  console.log = () => {};
  try {
    const r = new Report("00", "00", "t");
    r.check("a", "PASS");
    assert.equal(r.finalStatus(), "PASS");
    r.check("b", "PENDING");
    assert.equal(r.finalStatus(), "PENDING");
    r.check("c", "FAIL");
    assert.equal(r.finalStatus(), "FAIL");
  } finally {
    console.log = log;
  }
});
