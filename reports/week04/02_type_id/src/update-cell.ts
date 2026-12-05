import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { connectDevnet, rpc } from "./devnet";

const recordPath = "data/type-id-cells.json";
const updatePath = "data/type-id-update.json";

const newData = "CKBuilder Cell A v2";

function toScript(script: any) {
  return ccc.Script.from({
    codeHash: script.code_hash,
    hashType: script.hash_type,
    args: script.args,
  });
}

function decodeData(content: string) {
  return Buffer.from(content.slice(2), "hex").toString("utf8");
}

async function getLiveCell(txHash: string, index: number) {
  return rpc("get_live_cell", [
    {
      tx_hash: txHash,
      index: `0x${index.toString(16)}`,
    },
    true,
  ]);
}

async function main() {
  const record = JSON.parse(
    fs.readFileSync(recordPath, "utf8")
  );

  const cellA = record.cells.find(
    (cell: any) => cell.index === 0
  );

  const cellB = record.cells.find(
    (cell: any) => cell.index === 1
  );

  assert.ok(cellA);
  assert.ok(cellB);

  console.log("=== CKBuilder - Type ID Cell Update ===");
  console.log("Network: Local Devnet");

  let update: any;

  if (fs.existsSync(updatePath)) {
    update = JSON.parse(
      fs.readFileSync(updatePath, "utf8")
    );

    assert.equal(update.oldTxHash, record.txHash);
    console.log("Existing update transaction:", update.txHash);
    console.log("Mode: Verification only");
  } else {
    const { signer } = await connectDevnet();

    const oldCell = await getLiveCell(
      record.txHash,
      cellA.index
    );

    const untouchedCell = await getLiveCell(
      record.txHash,
      cellB.index
    );

    assert.equal(oldCell.status, "live");
    assert.equal(untouchedCell.status, "live");

    const output = oldCell.cell.output;
    const lock = toScript(output.lock);
    const type = toScript(output.type);

    const address = await signer.getRecommendedAddressObj();

    assert.equal(lock.hash(), address.script.hash());
    assert.equal(type.args, cellA.typeId);
    assert.equal(type.hash(), cellA.scriptHash);
    assert.equal(BigInt(output.capacity), 20000000000n);

    const oldData = decodeData(oldCell.cell.data.content);

    assert.equal(oldData, cellA.data);

    console.log("\n=== Before Update ===");
    console.log("OutPoint:", `${record.txHash}:0`);
    console.log("Cell Status:", oldCell.status);
    console.log("Type ID:", type.args);
    console.log("Script Hash:", type.hash());
    console.log("Capacity: 200 CKB");
    console.log("Data:", oldData);

    const tx = ccc.Transaction.from({
      inputs: [
        {
          previousOutput: {
            txHash: record.txHash,
            index: cellA.index,
          },
          since: 0,
        },
      ],
      outputs: [
        {
          lock,
          type,
          capacity: BigInt(output.capacity),
        },
      ],
      outputsData: [
        ccc.hexFrom(Buffer.from(newData, "utf8")),
      ],
    });

    await tx.completeInputsByCapacity(signer);
    await tx.completeFeeBy(signer);

    assert.equal(tx.outputs[0].type!.args, cellA.typeId);
    assert.equal(tx.outputs[0].type!.hash(), cellA.scriptHash);
    assert.equal(tx.outputs[0].capacity, 20000000000n);

    for (const input of tx.inputs) {
      const point = input.previousOutput;

      if (
        point.txHash === record.txHash &&
        BigInt(point.index) === 1n
      ) {
        throw new Error("Cell B must not be consumed");
      }
    }

    console.log("\n=== Update Transaction ===");
    console.log("Inputs:", tx.inputs.length);
    console.log("Outputs:", tx.outputs.length);
    console.log("New Data:", newData);
    console.log("Type ID Preserved: PASS");

    const txHash = await signer.sendTransaction(tx);

    update = {
      txHash,
      oldTxHash: record.txHash,
      oldIndex: cellA.index,
      newIndex: 0,
      typeId: cellA.typeId,
      scriptHash: cellA.scriptHash,
      lockHash: lock.hash(),
      oldData,
      newData,
    };

    fs.writeFileSync(
      updatePath,
      JSON.stringify(update, null, 2)
    );

    console.log("Transaction Hash:", txHash);
  }

  console.log("\n=== Waiting for Confirmation ===");

  let committed: any;

  for (let i = 0; i < 60; i++) {
    const result = await rpc("get_transaction", [
      update.txHash
    ]);

    const status = result?.tx_status?.status ?? "unknown";

    console.log("Transaction Status:", status);

    if (status === "committed") {
      committed = result;
      break;
    }

    if (status === "rejected") {
      throw new Error(JSON.stringify(result.tx_status));
    }

    await new Promise(resolve => setTimeout(resolve, 2000));
  }

  if (!committed) {
    throw new Error("Transaction confirmation timeout");
  }

  const consumed = committed.transaction.inputs.some(
    (input: any) =>
      input.previous_output.tx_hash === record.txHash &&
      BigInt(input.previous_output.index) === 0n
  );

  assert.ok(consumed);

  const oldCell = await getLiveCell(
    record.txHash,
    cellA.index
  );

  const newCell = await getLiveCell(
    update.txHash,
    update.newIndex
  );

  const untouchedCell = await getLiveCell(
    record.txHash,
    cellB.index
  );

  assert.notEqual(oldCell.status, "live");
  assert.equal(newCell.status, "live");
  assert.equal(untouchedCell.status, "live");

  const newOutput = newCell.cell.output;
  const newType = toScript(newOutput.type);
  const newLock = toScript(newOutput.lock);

  const actualData = decodeData(
    newCell.cell.data.content
  );

  assert.equal(newType.args, update.typeId);
  assert.equal(newType.hash(), update.scriptHash);
  assert.equal(newLock.hash(), update.lockHash);
  assert.equal(BigInt(newOutput.capacity), 20000000000n);
  assert.equal(actualData, newData);

  assert.equal(
    untouchedCell.cell.output.type.args,
    cellB.typeId
  );

  assert.equal(
    decodeData(untouchedCell.cell.data.content),
    cellB.data
  );

  console.log("\n=== Before / After Comparison ===");

  console.log("Old OutPoint:", `${record.txHash}:0`);
  console.log("New OutPoint:", `${update.txHash}:0`);

  console.log("Old Data:", update.oldData);
  console.log("New Data:", actualData);

  console.log("Old Type ID:", update.typeId);
  console.log("New Type ID:", newType.args);

  console.log("Old Script Hash:", update.scriptHash);
  console.log("New Script Hash:", newType.hash());

  console.log("Capacity: 200 CKB");
  console.log("Old Cell RPC Status:", oldCell.status);
  console.log("New Cell Status:", newCell.status);
  console.log("Cell B Status:", untouchedCell.status);

  console.log("\n=== Final Verification ===");
  console.log("Transaction Committed: PASS");
  console.log("Old Cell Consumed: PASS");
  console.log("New Cell Live: PASS");
  console.log("Data Updated: PASS");
  console.log("Type ID Preserved: PASS");
  console.log("Script Hash Preserved: PASS");
  console.log("Lock Script Preserved: PASS");
  console.log("Capacity Preserved: PASS");
  console.log("Cell B Unchanged: PASS");
  console.log("Update Result: SUCCESS");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
