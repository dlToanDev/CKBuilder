import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/core";
import {
  TOKEN,
  BASE_UNIT,
  MAX_U128,
  encodeAmount,
  decodeAmount,
  buildXudtArgs,
} from "./token-config";

const rawSupply = TOKEN.initialSupply * BASE_UNIT;
const encoded = encodeAmount(rawSupply);

// Sample hash for offline configuration testing.
const ownerLockHash = "0x" + "ab".repeat(32);
const args = buildXudtArgs(ownerLockHash);

console.log("=== CKBuilder - xUDT Configuration ===");

console.log("\n=== Token Metadata ===");
console.log("Name:", TOKEN.name);
console.log("Symbol:", TOKEN.symbol);
console.log("Standard:", TOKEN.standard);
console.log("Decimals:", TOKEN.decimals);
console.log("Network:", TOKEN.network);
console.log("Cell Capacity:", TOKEN.cellCapacity.toString(), "CKB");

console.log("\n=== Supply Configuration ===");
console.log("Initial Supply:", TOKEN.initialSupply.toString(), "CKBE");
console.log("Base Unit:", BASE_UNIT.toString());
console.log("Raw Supply:", rawSupply.toString());

console.log("\n=== xUDT Type Script Args ===");
console.log("Owner Hash Mode: Offline Sample");
console.log("Owner Lock Hash:", ownerLockHash);
console.log("Owner Lock Hash Size: 32 bytes");
console.log("Extension Flags: 0x00000000");
console.log("Flags Size: 4 bytes");
console.log("Extension Mode: Disabled");
console.log("Type Script Args:", args);
console.log("Args Size:", (args.length - 2) / 2, "bytes");

console.log("\n=== Token Data Encoding ===");
console.log("Data Type: uint128");
console.log("Byte Order: Little Endian");
console.log("Encoded Data: 0x" + encoded.toString("hex"));
console.log("Data Size:", encoded.length, "bytes");
console.log("Decoded Amount:", decodeAmount(encoded).toString());

console.log("\n=== Configuration Tests ===");

const values = [
  0n,
  1n,
  BASE_UNIT,
  rawSupply,
  (1n << 64n) - 1n,
  MAX_U128,
];

for (const value of values) {
  assert.equal(decodeAmount(encodeAmount(value)), value);
  assert.equal(decodeAmount("0x" + encodeAmount(value).toString("hex")), value);
  console.log("Round-trip:", value.toString(), "| PASS");
}

const rpcData = "0x" + encoded.toString("hex");
assert.equal(decodeAmount("0x" + encoded.toString("hex").toUpperCase()), rawSupply);

assert.throws(() => encodeAmount(-1n));
console.log("Negative Amount: REJECTED");

assert.throws(() => encodeAmount(MAX_U128 + 1n));
console.log("Overflow Amount: REJECTED");

assert.throws(() => decodeAmount(Buffer.alloc(15)));
console.log("Invalid Data Length: REJECTED");

for (const invalid of [
  rpcData.slice(2),
  "0x" + "00".repeat(15),
  "0x" + "00".repeat(17),
  rpcData + "zz",
  "0x" + "gg".repeat(16),
]) {
  assert.throws(() => decodeAmount(invalid), /expected 0x-prefixed 16-byte hex/);
}
console.log("Invalid RPC Hex: 5/5 REJECTED");

assert.throws(() => buildXudtArgs("0x1234"));
console.log("Invalid Owner Hash: REJECTED");

assert.equal((args.length - 2) / 2, 36);
assert.equal(args.slice(0, 66), ownerLockHash);
assert.equal(args.slice(66), "00000000");
assert.equal(ccc.fixedPointFrom(TOKEN.cellCapacity.toString()), 20000000000n);

console.log("\n=== Final Verification ===");
console.log("Encoding Tests: 6/6 PASS");
console.log("RPC Hex Round-trip Tests: 6/6 PASS");
console.log("Uppercase RPC Hex: PASS");
console.log("Invalid Data Tests: 4/4 PASS");
console.log("Invalid RPC Hex Tests: 5/5 PASS");
console.log("Owner Hash Structure: PASS");
console.log("Extension Flags: PASS");
console.log("Type Script Args: PASS");
console.log("Cell Capacity: 200 CKB = 20000000000 shannons - PASS");
console.log("Token Configuration: SUCCESS");
