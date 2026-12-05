import { ccc } from "@ckb-ccc/core";
import assert from "node:assert/strict";

export const TYPE_ID_CODE_HASH =
  "0x" + "545950455f4944".padStart(64, "0");

export function createTypeId(
  firstInput: ccc.CellInputLike,
  outputIndex: number
) {
  const args = ccc.hashTypeId(
    firstInput,
    outputIndex
  );

  return ccc.Script.from({
    codeHash: TYPE_ID_CODE_HASH,
    hashType: "type",
    args,
  });
}

// Sample input for offline testing only.
const firstInput = {
  since: 0,
  previousOutput: {
    txHash: "0x" + "11".repeat(32),
    index: 0,
  },
};

const typeA = createTypeId(firstInput, 0);
const typeB = createTypeId(firstInput, 1);

console.log("=== CKBuilder - Type ID Fundamentals ===");

console.log("\nSystem Script:");
console.log("Code Hash:", TYPE_ID_CODE_HASH);
console.log("Hash Type:", "type");

console.log("\nCell A:");
console.log("Output Index:", 0);
console.log("Type ID:", typeA.args);
console.log("Script Hash:", typeA.hash());

console.log("\nCell B:");
console.log("Output Index:", 1);
console.log("Type ID:", typeB.args);
console.log("Script Hash:", typeB.hash());

assert.equal(typeA.args.length, 66);
assert.equal(typeB.args.length, 66);
assert.notEqual(typeA.args, typeB.args);
assert.notEqual(typeA.hash(), typeB.hash());

assert.equal(
  createTypeId(firstInput, 0).args,
  typeA.args
);

console.log("\n=== Validation ===");
console.log("Type ID Length: 32 bytes - PASS");
console.log("Unique Type IDs: PASS");
console.log("Unique Script Hashes: PASS");
console.log("Deterministic Generation: PASS");
console.log("\nResult: 5/5 checks passed");