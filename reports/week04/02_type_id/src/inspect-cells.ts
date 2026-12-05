import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { rpc, RPC_URL } from "./devnet";

const TYPE_ID_CODE_HASH =
  "0x" + "545950455f4944".padStart(64, "0");

async function main() {
  const record = JSON.parse(
    fs.readFileSync("data/type-id-cells.json", "utf8")
  );

  console.log("=== CKBuilder - Type ID Inspection ===");
  console.log("Network: Local Devnet");
  console.log("RPC:", RPC_URL);
  console.log("Transaction Hash:", record.txHash);

  const tx = await rpc("get_transaction", [
    record.txHash
  ]);

  console.log("Transaction Status:", tx.tx_status.status);

  assert.equal(tx.tx_status.status, "committed");

  const firstInput = tx.transaction.inputs[0];

  const input = {
    since: firstInput.since,
    previousOutput: {
      txHash: firstInput.previous_output.tx_hash,
      index: firstInput.previous_output.index,
    },
  };

  const verifiedIds = [];
  const verifiedHashes = [];

  for (const item of record.cells) {
    const result = await rpc("get_live_cell", [
      {
        tx_hash: record.txHash,
        index: `0x${item.index.toString(16)}`,
      },
      true,
    ]);

    assert.equal(result.status, "live");

    const output = result.cell.output;
    const type = output.type;

    const script = ccc.Script.from({
      codeHash: type.code_hash,
      hashType: type.hash_type,
      args: type.args,
    });

    const scriptHash = script.hash();

    const data = Buffer.from(
      result.cell.data.content.slice(2),
      "hex"
    ).toString("utf8");

    const capacity = BigInt(output.capacity);

    const expectedTypeId = ccc.hashTypeId(
      input,
      item.index
    );

    assert.equal(type.code_hash, TYPE_ID_CODE_HASH);
    assert.equal(type.hash_type, "type");
    assert.equal(type.args.length, 66);
    assert.equal(type.args, item.typeId);
    assert.equal(type.args, expectedTypeId);
    assert.equal(scriptHash, item.scriptHash);
    assert.equal(capacity, 20000000000n);
    assert.equal(data, item.data);

    verifiedIds.push(type.args);
    verifiedHashes.push(scriptHash);

    console.log(
      `\n=== Cell ${item.index === 0 ? "A" : "B"} ===`
    );

    console.log("Output Index:", item.index);
    console.log("Cell Status:", result.status);
    console.log(
      "Capacity:",
      ccc.fixedPointToString(capacity),
      "CKB"
    );
    console.log("Type ID:", type.args);
    console.log("Type Script Hash:", scriptHash);
    console.log("Code Hash:", type.code_hash);
    console.log("Hash Type:", type.hash_type);
    console.log("Lock Args:", output.lock.args);
    console.log("Data:", data);
    console.log("Type ID Recalculation: PASS");
    console.log("Record Verification: PASS");
  }

  assert.equal(verifiedIds.length, 2);
  assert.notEqual(verifiedIds[0], verifiedIds[1]);
  assert.notEqual(verifiedHashes[0], verifiedHashes[1]);

  console.log("\n=== Final Verification ===");
  console.log("Live Cells: 2/2");
  console.log("Type ID Length: 32 bytes - PASS");
  console.log("Type ID Recalculation: PASS");
  console.log("Unique Type IDs: PASS");
  console.log("Unique Script Hashes: PASS");
  console.log("On-chain Data Verification: PASS");
  console.log("Inspection Result: SUCCESS");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
