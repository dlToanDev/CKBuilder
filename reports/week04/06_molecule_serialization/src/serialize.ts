import { BuilderProfile, sampleProfile } from "./schema";
import { writeFileSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";

const encoded = BuilderProfile.encode(sampleProfile);
const binary = Buffer.from(encoded);
const hex = "0x" + binary.toString("hex");

console.log("=== CKBuilder - Molecule Serialization ===");

console.log("\n=== Original Data ===");
console.log("ID:", sampleProfile.id.toString());
console.log("Score:", sampleProfile.score.toString());
console.log("Name:", sampleProfile.name.toString("utf8"));
console.log("Active:", sampleProfile.active.toString());

console.log("\n=== Serialized Data ===");
console.log("Hex:", hex);
console.log("Binary Size:", binary.length, "bytes");

const totalSize = binary.readUInt32LE(0);

const offsets = [
    binary.readUInt32LE(4),
    binary.readUInt32LE(8),
    binary.readUInt32LE(12),
    binary.readUInt32LE(16),
];

console.log("\n=== Molecule Table Header ===");
console.log("Total Size:", totalSize);
console.log("ID Offset:", offsets[0]);
console.log("Score Offset:", offsets[1]);
console.log("Name Offset:", offsets[2]);
console.log("Active Offset:", offsets[3]);

console.log("\n=== Binary Payload ===");

console.table([
    {
        Field: "ID",
        Offset: offsets[0],
        Hex: binary.subarray(20, 24).toString("hex")
    },
    {
        Field: "Score",
        Offset: offsets[1],
        Hex: binary.subarray(24, 32).toString("hex")
    },
    {
        Field: "Name",
        Offset: offsets[2],
        Hex: binary.subarray(32, 45).toString("hex")
    },
    {
        Field: "Active",
        Offset: offsets[3],
        Hex: binary.subarray(45, 46).toString("hex")
    }
]);

assert.equal(binary.length, 46);
assert.equal(totalSize, binary.length);
assert.deepEqual(offsets, [20, 24, 32, 45]);
assert.equal(binary.readUInt32LE(20), 1);
assert.equal(binary.readBigUInt64LE(24), 100n);
assert.equal(binary.readUInt32LE(32), 9);
assert.equal(binary.subarray(36, 45).toString("utf8"), "CKBuilder");
assert.equal(binary.readUInt8(45), 1);

mkdirSync("build", { recursive: true });

writeFileSync("build/profile.bin", binary);
writeFileSync("build/profile.hex", hex);

console.log("\n=== Final Verification ===");
console.log("Binary Size: PASS");
console.log("Table Header: PASS");
console.log("Field Offsets: PASS");
console.log("Payload Verification: PASS");
console.log("Binary Export: PASS");
console.log("Serialization Result: SUCCESS");
