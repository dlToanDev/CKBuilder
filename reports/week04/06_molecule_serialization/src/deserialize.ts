import { BuilderProfile, sampleProfile } from "./schema";
import { bytesFrom } from "@ckb-ccc/core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const binary = readFileSync("build/profile.bin");
const hex = readFileSync("build/profile.hex", "utf8").trim();

console.log("=== CKBuilder - Molecule Deserialization ===");

console.log("\n=== Input Binary ===");
console.log("Source: build/profile.bin");
console.log("Binary Size:", binary.length, "bytes");
console.log("Hex:", hex);

const decoded = BuilderProfile.decode(binary);

const name = Buffer.from(
    bytesFrom(decoded.name)
).toString("utf8");

console.log("\n=== Decoded Profile ===");
console.log("ID:", decoded.id.toString());
console.log("Score:", decoded.score.toString());
console.log("Name:", name);
console.log("Active:", decoded.active.toString());

assert.equal(BigInt(decoded.id), sampleProfile.id);
assert.equal(BigInt(decoded.score), sampleProfile.score);
assert.equal(name, sampleProfile.name.toString("utf8"));
assert.equal(BigInt(decoded.active), sampleProfile.active);

console.log("\n=== Data Comparison ===");

console.table([
    {
        Field: "ID",
        Original: sampleProfile.id.toString(),
        Decoded: decoded.id.toString(),
        Result: "PASS"
    },
    {
        Field: "Score",
        Original: sampleProfile.score.toString(),
        Decoded: decoded.score.toString(),
        Result: "PASS"
    },
    {
        Field: "Name",
        Original: sampleProfile.name.toString("utf8"),
        Decoded: name,
        Result: "PASS"
    },
    {
        Field: "Active",
        Original: sampleProfile.active.toString(),
        Decoded: decoded.active.toString(),
        Result: "PASS"
    }
]);

const reencoded = Buffer.from(
    BuilderProfile.encode(decoded)
);

assert.deepEqual(reencoded, binary);
assert.equal("0x" + binary.toString("hex"), hex);

console.log("\n=== Round-trip Verification ===");
console.log("Original Size:", binary.length, "bytes");
console.log("Re-encoded Size:", reencoded.length, "bytes");
console.log("Binary Equality: PASS");
console.log("Hex Consistency: PASS");

console.log("\n=== Final Verification ===");
console.log("Field Verification: 4/4 PASS");
console.log("Round-trip Verification: PASS");
console.log("Data Integrity: PASS");
console.log("Deserialization Result: SUCCESS");
