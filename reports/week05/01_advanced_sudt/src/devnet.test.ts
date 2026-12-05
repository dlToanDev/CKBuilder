import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { connectDevnet, getDevnetSudtScript, RPC_URL } from "./devnet";

const exported = JSON.parse(
  fs.readFileSync(new URL("../data/system-scripts.json", import.meta.url), "utf8")
);

test("registers the Devnet sUDT deployment and its dependency with CCC", async (t) => {
  const previousKey = process.env.CKB_PRIVATE_KEY;
  // Public dummy key, used only with mocked RPC responses; never signs or sends.
  process.env.CKB_PRIVATE_KEY = "0x" + "01".repeat(32);

  const calls: string[] = [];
  const genesis = {
    transactions: [
      {
        hash: "0x" + "11".repeat(32),
        outputs: [
          {},
          { type: { code_hash: "0x" + "22".repeat(32), hash_type: "type", args: "0x" } },
          { type: { code_hash: "0x" + "33".repeat(32), hash_type: "type", args: "0x" } },
        ],
      },
      { hash: "0x" + "44".repeat(32) },
    ],
  };

  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, RPC_URL);
    const request = JSON.parse(options.body as string);
    calls.push(request.method);
    assert.ok(["get_block_by_number", "get_blockchain_info"].includes(request.method));
    return new Response(JSON.stringify({
      jsonrpc: "2.0",
      id: request.id,
      result: request.method === "get_block_by_number" ? genesis : { chain: "ckb_dev" },
    }));
  });

  try {
    const { client, signer } = await connectDevnet();
    const info = await client.getKnownScript(ccc.KnownScript.SUdt);
    const expected = ccc.ScriptInfo.from(exported.devnet.sudt.script);
    assert.deepEqual(info, expected);
    assert.notEqual(info.codeHash, exported.testnet.sudt.script.codeHash);
    assert.notEqual(info.codeHash, exported.mainnet.sudt.script.codeHash);

    const owner = await signer.getRecommendedAddressObj();
    const type = await ccc.Script.fromKnownScript(
      client, ccc.KnownScript.SUdt, owner.script.hash()
    );
    assert.equal(type.codeHash, expected.codeHash);
    assert.equal(type.hashType, "type");
    assert.equal(type.args, owner.script.hash());

    const tx = ccc.Transaction.from({});
    await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.SUdt);
    assert.deepEqual(tx.cellDeps, expected.cellDeps.map(({ cellDep }) => cellDep));
    assert.deepEqual(calls, ["get_block_by_number", "get_blockchain_info"]);
  } finally {
    if (previousKey === undefined) delete process.env.CKB_PRIVATE_KEY;
    else process.env.CKB_PRIVATE_KEY = previousKey;
  }
});

test("rejects a missing Devnet sUDT instead of using another network", () => {
  assert.throws(
    () => getDevnetSudtScript({}),
    /Missing Devnet sUDT script/
  );
  assert.throws(
    () => getDevnetSudtScript({ ...exported, devnet: {} }),
    /Missing Devnet sUDT script/
  );
});

test("rejects a Devnet sUDT configuration without a cell dependency", () => {
  assert.throws(
    () => getDevnetSudtScript({
      devnet: { sudt: { script: { ...exported.devnet.sudt.script, cellDeps: [] } } },
    }),
    /Missing Devnet sUDT script or cell dependency/
  );
});
