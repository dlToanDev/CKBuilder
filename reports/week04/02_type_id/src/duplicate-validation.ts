import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { connectDevnet, rpc } from "./devnet";

const TYPE_ID_CODE_HASH =
  "0x" + "545950455f4944".padStart(64, "0");

function toScript(script: any) {
  return ccc.Script.from({
    codeHash: script.code_hash,
    hashType: script.hash_type,
    args: script.args,
  });
}

function hexNum(value: any) {
  return "0x" + BigInt(value).toString(16);
}

function rpcScript(script: any) {
  if (!script) return null;

  return {
    code_hash: script.codeHash,
    hash_type: script.hashType,
    args: script.args,
  };
}

function rpcOutPoint(point: any) {
  return {
    tx_hash: point.txHash,
    index: hexNum(point.index),
  };
}

// Convert a signed CCC transaction to CKB RPC format.
function toRpcTransaction(tx: ccc.Transaction) {
  return {
    version: hexNum(tx.version),

    cell_deps: tx.cellDeps.map(dep => ({
      out_point: rpcOutPoint(dep.outPoint),
      dep_type:
        dep.depType === "depGroup"
          ? "dep_group"
          : dep.depType,
    })),

    header_deps: tx.headerDeps,

    inputs: tx.inputs.map(input => ({
      since: hexNum(input.since),
      previous_output: rpcOutPoint(input.previousOutput),
    })),

    outputs: tx.outputs.map(output => ({
      capacity: hexNum(output.capacity),
      lock: rpcScript(output.lock),
      type: rpcScript(output.type),
    })),

    outputs_data: tx.outputsData,
    witnesses: tx.witnesses,
  };
}

async function getLiveCell(txHash: string, index: number) {
  return rpc("get_live_cell", [
    {
      tx_hash: txHash,
      index: hexNum(index),
    },
    true,
  ]);
}

function decodeData(content: string) {
  return Buffer.from(
    content.slice(2),
    "hex"
  ).toString("utf8");
}

async function main() {
  const { signer } = await connectDevnet();

  const creation = JSON.parse(
    fs.readFileSync("data/type-id-cells.json", "utf8")
  );

  const update = JSON.parse(
    fs.readFileSync("data/type-id-update.json", "utf8")
  );

  const cellA = await getLiveCell(
    update.txHash,
    update.newIndex
  );

  const cellB = await getLiveCell(
    creation.txHash,
    1
  );

  assert.equal(cellA.status, "live");
  assert.equal(cellB.status, "live");

  const lock = toScript(cellA.cell.output.lock);
  const type = toScript(cellA.cell.output.type);

  const address = await signer.getRecommendedAddressObj();

  assert.equal(lock.hash(), address.script.hash());
  assert.equal(type.codeHash, TYPE_ID_CODE_HASH);
  assert.equal(type.args, update.typeId);
  assert.equal(type.hash(), update.scriptHash);

  const originalData = decodeData(
    cellA.cell.data.content
  );

  assert.equal(originalData, "CKBuilder Cell A v2");

  console.log("=== CKBuilder - Duplicate Type ID Validation ===");
  console.log("Network: Local Devnet");
  console.log("Mode: Script validation only");
  console.log("Broadcast: DISABLED");

  console.log("\n=== Original Cell A ===");
  console.log("OutPoint:", `${update.txHash}:${update.newIndex}`);
  console.log("Type ID:", type.args);
  console.log("Data:", originalData);
  console.log("Status:", cellA.status);

  async function buildTransaction(duplicate: boolean) {
    const tx = ccc.Transaction.from({
      inputs: [
        {
          previousOutput: {
            txHash: update.txHash,
            index: update.newIndex,
          },
          since: 0,
        },
      ],

      outputs: [
        {
          lock,
          type,
          capacity: ccc.fixedPointFrom(200),
        },
        {
          lock,
          type: ccc.Script.from({
            codeHash: TYPE_ID_CODE_HASH,
            hashType: "type",
            args: "0x" + "00".repeat(32),
          }),
          capacity: ccc.fixedPointFrom(200),
        },
      ],

      outputsData: [
        ccc.hexFrom(Buffer.from("CKBuilder Cell A v2")),
        ccc.hexFrom(Buffer.from("CKBuilder Cell Copy")),
      ],
    });

    await tx.completeInputsByCapacity(signer);

    tx.outputs[1].type = ccc.Script.from({
      codeHash: TYPE_ID_CODE_HASH,
      hashType: "type",
      args: duplicate
        ? type.args
        : ccc.hashTypeId(tx.inputs[0], 1),
    });

    await tx.completeFeeBy(signer);

    if (!duplicate) {
      assert.equal(
        tx.outputs[1].type!.args,
        ccc.hashTypeId(tx.inputs[0], 1)
      );
    }

    assert.ok(
      tx.inputs.some(input =>
        input.previousOutput.txHash === update.txHash &&
        BigInt(input.previousOutput.index) ===
          BigInt(update.newIndex)
      )
    );

    // Never consume Cell B.
    assert.ok(
      !tx.inputs.some(input =>
        input.previousOutput.txHash === creation.txHash &&
        BigInt(input.previousOutput.index) === 1n
      )
    );

    const signed = await signer.signTransaction(tx);

    return signed;
  }

  console.log("\n=== TEST 01 - Valid Type IDs ===");

  const validTx = await buildTransaction(false);

  const validIdA = validTx.outputs[0].type!.args;
  const validIdB = validTx.outputs[1].type!.args;

  assert.notEqual(validIdA, validIdB);

  console.log("Output 0 Type ID:", validIdA);
  console.log("Output 1 Type ID:", validIdB);
  console.log("Duplicate Type ID: false");

  const validResult = await rpc("estimate_cycles", [
    toRpcTransaction(validTx),
  ]);

  assert.ok(BigInt(validResult.cycles) > 0n);

  console.log("Cycles:", BigInt(validResult.cycles).toString());
  console.log("Script Validation: ACCEPTED");
  console.log("Valid Transaction Test: PASS");

  console.log("\n=== TEST 02 - Duplicate Type ID ===");

  const invalidTx = await buildTransaction(true);

  const invalidIdA = invalidTx.outputs[0].type!.args;
  const invalidIdB = invalidTx.outputs[1].type!.args;

  assert.equal(invalidIdA, invalidIdB);

  console.log("Output 0 Type ID:", invalidIdA);
  console.log("Output 1 Type ID:", invalidIdB);
  console.log("Duplicate Type ID: true");

  let rejection = "";

  try {
    await rpc("estimate_cycles", [
      toRpcTransaction(invalidTx),
    ]);
  } catch (error) {
    rejection =
      error instanceof Error
        ? error.message
        : String(error);
  }

  assert.ok(
    rejection,
    "Duplicate transaction was unexpectedly accepted"
  );

  console.log("RPC Error:", rejection);

  const expectedError =
    /ValidationFailure\s*\(\s*-2\s*\)|error code\s*[:=]?\s*-2\b|ERROR_TOO_MANY_CELLS/i
      .test(rejection);

  const typeIdError =
    rejection.includes(TYPE_ID_CODE_HASH.slice(2)) ||
    rejection.includes(type.hash().slice(2)) ||
    /(?:\.Type\b|TYPE_ID|TypeId)/i.test(rejection);

  assert.ok(
    expectedError && typeIdError,
    "Rejection was not confirmed as the expected Type ID error"
  );

  console.log("Script Validation: REJECTED");
  console.log("Type ID Error Code: -2");
  console.log("Duplicate Type ID Test: PASS");

  console.log("\n=== Cell Safety Verification ===");

  const finalA = await getLiveCell(
    update.txHash,
    update.newIndex
  );

  const finalB = await getLiveCell(
    creation.txHash,
    1
  );

  assert.equal(finalA.status, "live");
  assert.equal(finalB.status, "live");

  assert.deepEqual(finalA.cell, cellA.cell);
  assert.deepEqual(finalB.cell, cellB.cell);

  console.log("Cell A Status:", finalA.status);
  console.log(
    "Cell A Data:",
    decodeData(finalA.cell.data.content)
  );

  console.log("Cell B Status:", finalB.status);
  console.log(
    "Cell B Data:",
    decodeData(finalB.cell.data.content)
  );

  console.log("\n=== Final Verification ===");
  console.log("Valid Transaction: PASS");
  console.log("Duplicate Rejection: PASS");
  console.log("Expected Error Code -2: PASS");
  console.log("Cell A Preserved: PASS");
  console.log("Cell B Preserved: PASS");
  console.log("Broadcasted Transactions: 0");
  console.log("Validation Result: SUCCESS");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
