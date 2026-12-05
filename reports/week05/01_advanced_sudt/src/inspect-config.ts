import assert from "node:assert/strict";

import {
    TOKEN_CONFIG,
    TOKEN_UNIT,
    INITIAL_SUPPLY,
    encodeAmount,
    decodeAmount
} from "./token-config";

console.log("=== CKBuilder - Token Configuration ===");

console.log("\n=== Token Metadata ===");
console.log("Name:", TOKEN_CONFIG.name);
console.log("Symbol:", TOKEN_CONFIG.symbol);
console.log("Standard:", TOKEN_CONFIG.standard);
console.log("Decimals:", TOKEN_CONFIG.decimals);
console.log("Network:", TOKEN_CONFIG.network);
console.log("Cell Capacity:", TOKEN_CONFIG.cellCapacity.toString(), "CKB");

console.log("\n=== Supply Configuration ===");
console.log("Initial Supply:", TOKEN_CONFIG.initialSupply.toString(), "CKBA");
console.log("Base Unit:", TOKEN_UNIT.toString());
console.log("Raw Supply:", INITIAL_SUPPLY.toString());

const encoded = encodeAmount(INITIAL_SUPPLY);
const decoded = decodeAmount(encoded);

console.log("\n=== Token Data Encoding ===");
console.log("Data Type: uint128");
console.log("Byte Order: Little Endian");
console.log("Encoded Data:", encoded);
console.log("Data Size:", (encoded.length - 2) / 2, "bytes");
console.log("Decoded Amount:", decoded.toString());

console.log("\n=== Configuration Tests ===");

const tests = [
    0n,
    1n,
    TOKEN_UNIT,
    INITIAL_SUPPLY,
    (1n << 64n) + 1n,
    (1n << 128n) - 1n
];

for (const amount of tests) {
    assert.equal(
        decodeAmount(encodeAmount(amount)),
        amount
    );

    console.log("Round-trip:", amount.toString(), "| PASS");
}

assert.throws(() => encodeAmount(-1n));
assert.throws(() => encodeAmount(1n << 128n));
assert.throws(() => decodeAmount("0x01"));

console.log("Negative Amount: REJECTED");
console.log("Overflow Amount: REJECTED");
console.log("Invalid Data Length: REJECTED");

console.log("\n=== Final Verification ===");
console.log("Encoding Tests: 6/6 PASS");
console.log("Invalid Data Tests: 3/3 PASS");
console.log("Token Configuration: SUCCESS");
