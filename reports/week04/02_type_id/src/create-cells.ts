import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { connectDevnet, rpc, RPC_URL } from "./devnet";

const TYPE_ID_CODE_HASH =
  "0x" + "545950455f4944".padStart(64, "0");

async function main() {
  const recordPath = "data/type-id-cells.json";

  if (fs.existsSync(recordPath)) {
    throw new Error(
      "Creation record already exists. Inspect it before creating more cells."
    );
  }

  const { client, signer } = await connectDevnet();
  const address = await signer.getRecommendedAddressObj();

  console.log("=== CKBuilder - Type ID Cell Creation ===");
  console.log("Network: Local Devnet");
  console.log("RPC:", RPC_URL);
  console.log("Address:", address.toString());
  console.log(
    "Balance:",
    ccc.fixedPointToString(await signer.getBalance()),
    "CKB"
  );

  const placeholder = ccc.Script.from({
    codeHash: TYPE_ID_CODE_HASH,
    hashType: "type",
    args: "0x" + "00".repeat(32),
  });

  const messages = [
    "CKBuilder Cell A v1",
    "CKBuilder Cell B v1",
  ];

  const tx = ccc.Transaction.from({
    outputs: messages.map(() => ({
      lock: address.script,
      type: placeholder,
      capacity: ccc.fixedPointFrom(200),
    })),
    outputsData: messages.map(message =>
      ccc.hexFrom(Buffer.from(message, "utf8"))
    ),
  });

  await tx.completeInputsByCapacity(signer);

  assert.ok(tx.inputs.length > 0);

  for (let i = 0; i < 2; i++) {
    tx.outputs[i].type = ccc.Script.from({
      codeHash: TYPE_ID_CODE_HASH,
      hashType: "type",
      args: ccc.hashTypeId(tx.inputs[0], i),
    });
  }

  await tx.completeFeeBy(signer);

  const typeA = tx.outputs[0].type!;
  const typeB = tx.outputs[1].type!;

  assert.equal(typeA.args, ccc.hashTypeId(tx.inputs[0], 0));
  assert.equal(typeB.args, ccc.hashTypeId(tx.inputs[0], 1));
  assert.notEqual(typeA.args, typeB.args);

  console.log("\n=== Transaction Preparation ===");
  console.log("Inputs:", tx.inputs.length);
  console.log("Outputs:", tx.outputs.length);
  console.log("Type ID Cell A:", typeA.args);
  console.log("Type ID Cell B:", typeB.args);

  const txHash = await signer.sendTransaction(tx);

  console.log("\n=== Transaction Submitted ===");
  console.log("Transaction Hash:", txHash);

  const record = {
    txHash,
    cells: [
      {
        index: 0,
        typeId: typeA.args,
        scriptHash: typeA.hash(),
        data: messages[0],
      },
      {
        index: 1,
        typeId: typeB.args,
        scriptHash: typeB.hash(),
        data: messages[1],
      },
    ],
  };

  fs.mkdirSync("data", { recursive: true });

  fs.writeFileSync(
    recordPath,
    JSON.stringify(record, null, 2)
  );

  console.log("Waiting for confirmation...");

  let confirmed = false;

  for (let attempt = 0; attempt < 60; attempt++) {
    const result = await rpc("get_transaction", [txHash]);
    const status = result?.tx_status?.status ?? "unknown";

    console.log("Transaction status:", status);

    if (status === "committed") {
      confirmed = true;
      break;
    }

    if (status === "rejected") {
      throw new Error(JSON.stringify(result.tx_status));
    }

    await new Promise(resolve => setTimeout(resolve, 2000));
  }

  if (!confirmed) {
    throw new Error("Transaction confirmation timeout");
  }

  const transaction = await rpc("get_transaction", [txHash]);

  assert.equal(transaction.tx_status.status, "committed");

  console.log("\n=== On-chain Verification ===");
  console.log("Status:", transaction.tx_status.status);
  console.log("Block Hash:", transaction.tx_status.block_hash);

  for (const cell of record.cells) {
    const liveCell = await rpc("get_live_cell", [
      {
        tx_hash: txHash,
        index: `0x${cell.index.toString(16)}`,
      },
      true,
    ]);

    assert.equal(liveCell.status, "live");
    assert.equal(liveCell.cell.output.type.args, cell.typeId);
    assert.equal(liveCell.cell.output.type.code_hash, TYPE_ID_CODE_HASH);
    assert.equal(liveCell.cell.output.type.hash_type, "type");

    const capacity = BigInt(liveCell.cell.output.capacity);

    assert.equal(capacity, 20000000000n);

    const message = Buffer.from(
      liveCell.cell.data.content.slice(2),
      "hex"
    ).toString("utf8");

    assert.equal(message, cell.data);

    console.log(`\nCell ${cell.index === 0 ? "A" : "B"}:`);
    console.log("Output Index:", cell.index);
    console.log("Type ID:", cell.typeId);
    console.log("Capacity:", ccc.fixedPointToString(capacity), "CKB");
    console.log("Data:", message);
    console.log("Cell Status:", liveCell.status);
  }

  console.log("\nUnique Type IDs: PASS");
  console.log("Transaction Committed: PASS");
  console.log("Live Cells: 2/2 verified");
  console.log("Creation Result: SUCCESS");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
