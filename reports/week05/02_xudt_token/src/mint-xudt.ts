import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  connectDevnet,
  rpc,
  RPC_URL,
} from "./devnet";

import {
  TOKEN,
  BASE_UNIT,
  encodeAmount,
  decodeAmount,
  buildXudtArgs,
} from "./token-config";

const RECORD_PATH = "data/mint-record.json";
const RAW_SUPPLY = TOKEN.initialSupply * BASE_UNIT;

async function main() {
  console.log("=== CKBuilder - xUDT Token Minting ===");

  const { client, signer } = await connectDevnet();
  const address = await signer.getRecommendedAddressObj();

  const expectedArgs = process.env.ISSUER_LOCK_ARGS;

  assert.ok(expectedArgs, "Missing ISSUER_LOCK_ARGS");
  assert.equal(
    address.script.args.toLowerCase(),
    expectedArgs.toLowerCase(),
    "Unexpected issuer account"
  );

  console.log("\n=== Issuer Configuration ===");
  console.log("Network: Local Devnet");
  console.log("RPC:", RPC_URL);
  console.log("Address:", address.toString());
  console.log(
    "CKB Balance:",
    ccc.fixedPointToString(await signer.getBalance())
  );

  const scripts = JSON.parse(
    fs.readFileSync("data/system-scripts.json", "utf8")
  );

  const info = ccc.ScriptInfo.from(
    scripts.devnet.xudt.script
  );

  const ownerLockHash = address.script.hash();
  const args = buildXudtArgs(ownerLockHash);

  const tokenType = ccc.Script.from({
    codeHash: info.codeHash,
    hashType: info.hashType,
    args,
  });

  console.log("\n=== xUDT Contract Configuration ===");
  console.log("Code Hash:", tokenType.codeHash);
  console.log("Hash Type:", tokenType.hashType);
  console.log("Owner Lock Hash:", ownerLockHash);
  console.log("Extension Flags: 0x00000000");
  console.log("Type Script Args:", args);
  console.log("Args Size:", (args.length - 2) / 2, "bytes");
  console.log("Token Type Hash:", tokenType.hash());

  assert.equal(tokenType.hashType, "type");
  assert.ok(info.cellDeps.length > 0);

  let matchingContract = false;

  for (const { cellDep } of info.cellDeps) {
    const cell = await rpc("get_live_cell", [
      {
        tx_hash: cellDep.outPoint.txHash,
        index: "0x" +
          BigInt(cellDep.outPoint.index).toString(16),
      },
      true,
    ]);

    assert.equal(cell.status, "live");

    const type = cell.cell.output.type;

    if (type) {
      const script = ccc.Script.from({
        codeHash: type.code_hash,
        hashType: type.hash_type,
        args: type.args,
      });

      if (script.hash() === info.codeHash) {
        matchingContract = true;
      }
    }
  }

  assert.ok(matchingContract, "xUDT contract mismatch");

  console.log("Contract Verification: PASS");

  const expectedData =
    "0x" + encodeAmount(RAW_SUPPLY).toString("hex");

  let txHash: string;

  if (fs.existsSync(RECORD_PATH)) {
    const record = JSON.parse(
      fs.readFileSync(RECORD_PATH, "utf8")
    );

    assert.equal(record.typeHash, tokenType.hash());
    assert.equal(record.amount, RAW_SUPPLY.toString());

    txHash = record.txHash;

    console.log("\n=== Existing Mint Transaction ===");
    console.log("Transaction Hash:", txHash);
    console.log("Mode: Verification Only");
  } else {
    const existing = await rpc("get_cells", [
      {
        script: {
          code_hash: tokenType.codeHash,
          hash_type: tokenType.hashType,
          args: tokenType.args,
        },
        script_type: "type",
        script_search_mode: "exact",
      },
      "asc",
      "0x1",
    ]);

    assert.equal(
      existing.objects.length,
      0,
      "Token already has live Cells"
    );

    console.log("\n=== Existing Token Supply ===");
    console.log("Existing Token Cells: 0");

    const tx = ccc.Transaction.from({
      cellDeps: info.cellDeps.map(
        ({ cellDep }) => cellDep
      ),
      outputs: [{
        lock: address.script,
        type: tokenType,
        capacity: ccc.fixedPointFrom(TOKEN.cellCapacity.toString()),
      }],
      outputsData: [expectedData],
    });

    await tx.completeInputsByCapacity(signer);
    await tx.completeFeeBy(signer);

    let ownerInputFound = false;

    for (const input of tx.inputs) {
      const cell = await input.getCell(client);

      if (cell.cellOutput.lock.hash() === ownerLockHash) {
        ownerInputFound = true;
      }
    }

    assert.ok(
      ownerInputFound,
      "Missing issuer authorization input"
    );

    console.log("\n=== Mint Transaction ===");
    console.log("Token:", TOKEN.symbol);
    console.log("Mint Amount:", TOKEN.initialSupply.toString(), TOKEN.symbol);
    console.log("Raw Amount:", RAW_SUPPLY.toString());
    console.log("Token Data:", expectedData);
    console.log("Inputs:", tx.inputs.length);
    console.log("Outputs:", tx.outputs.length);
    console.log("Owner Authorization: PASS");

    txHash = await signer.sendTransaction(tx);

    fs.mkdirSync("data", { recursive: true });

    fs.writeFileSync(
      RECORD_PATH,
      JSON.stringify({
        txHash,
        outputIndex: 0,
        typeHash: tokenType.hash(),
        codeHash: tokenType.codeHash,
        hashType: tokenType.hashType,
        args: tokenType.args,
        ownerLockHash,
        amount: RAW_SUPPLY.toString(),
        data: expectedData,
      }, null, 2)
    );

    console.log("\n=== Transaction Submitted ===");
    console.log("Transaction Hash:", txHash);
  }

  console.log("\n=== Waiting for Confirmation ===");

  let confirmed = false;

  for (let attempt = 0; attempt < 60; attempt++) {
    const result = await rpc(
      "get_transaction",
      [txHash]
    );

    const status =
      result?.tx_status?.status ?? "unknown";

    console.log("Transaction Status:", status);

    if (status === "committed") {
      confirmed = true;
      break;
    }

    if (status === "rejected") {
      throw new Error(JSON.stringify(result.tx_status));
    }

    await new Promise(resolve =>
      setTimeout(resolve, 2000)
    );
  }

  assert.ok(confirmed, "Transaction confirmation timeout");

  const liveCell = await rpc("get_live_cell", [
    {
      tx_hash: txHash,
      index: "0x0",
    },
    true,
  ]);

  assert.equal(
    liveCell.status,
    "live",
    "Mint Cell is not live; it may already have been transferred or consumed"
  );

  const output = liveCell.cell?.output;

  assert.ok(output, "Live token Cell output is missing");
  assert.ok(output.type, "Token Cell is missing its xUDT Type Script");

  const actualType = ccc.Script.from({
    codeHash: output.type.code_hash,
    hashType: output.type.hash_type,
    args: output.type.args,
  });

  const actualLock = ccc.Script.from({
    codeHash: output.lock.code_hash,
    hashType: output.lock.hash_type,
    args: output.lock.args,
  });

  const actualData = liveCell.cell?.data?.content;

  assert.equal(typeof actualData, "string", "Token Cell data is missing");

  const amount = decodeAmount(actualData);

  assert.equal(actualType.hash(), tokenType.hash(), "Unexpected xUDT Type Script");
  assert.equal(actualLock.hash(), ownerLockHash, "Unexpected token Cell owner");
  assert.equal(actualData, expectedData, "Token data does not match the mint amount");
  assert.equal(amount, RAW_SUPPLY, "Unexpected minted token amount");
  assert.equal(
    BigInt(output.capacity),
    ccc.fixedPointFrom(TOKEN.cellCapacity.toString()),
    "Unexpected token Cell capacity"
  );

  console.log("\n=== On-chain Token Cell ===");
  console.log("Transaction Hash:", txHash);
  console.log("Output Index: 0");
  console.log("Cell Status:", liveCell.status);
  console.log("Capacity:", TOKEN.cellCapacity.toString(), "CKB");
  console.log("Token Type Hash:", actualType.hash());
  console.log("Token Data:", actualData);
  console.log("Raw Amount:", amount.toString());
  console.log(
    "Token Amount:",
    (amount / BASE_UNIT).toString(),
    TOKEN.symbol
  );

  console.log("\n=== Final Verification ===");
  console.log("Transaction Committed: PASS");
  console.log("Live Token Cell: PASS");
  console.log("Type Script Verification: PASS");
  console.log("Issuer Ownership: PASS");
  console.log("Cell Capacity Verification: PASS");
  console.log("Mint Amount Verification: PASS");
  console.log("Token Minting: SUCCESS");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
