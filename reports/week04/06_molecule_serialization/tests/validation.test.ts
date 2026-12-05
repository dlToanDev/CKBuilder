import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bytesFrom } from "@ckb-ccc/core";
import { BuilderProfile, sampleProfile } from "../src/schema";
import { validateProfile } from "../src/validate";

const original = readFileSync("build/profile.bin");

let passed = 0;
let failed = 0;

function test(name: string, action: () => void) {
    try {
        action();
        passed++;
        console.log(`[PASS] ${name}`);
    } catch (error) {
        failed++;
        console.log(`[FAIL] ${name}`);
        console.log(error);
    }
}

function modify(offset: number, value: number) {
    const binary = Buffer.from(original);
    binary.writeUInt32LE(value, offset);
    return binary;
}

console.log("=== Valid Profile Tests ===");

test("Valid Profile: ACCEPTED", () => {
    const result = validateProfile(original);
    assert.equal(BigInt(result.id), 1n);
    assert.equal(BigInt(result.score), 100n);
    assert.equal(BigInt(result.active), 1n);
    assert.equal(
        Buffer.from(bytesFrom(result.name)).toString("utf8"),
        "CKBuilder"
    );
});

test("Empty Name: ACCEPTED", () => {
    const binary = BuilderProfile.encode({
        ...sampleProfile,
        name: Buffer.from("")
    });

    const result = validateProfile(binary);
    assert.equal(bytesFrom(result.name).length, 0);
});

test("UTF-8 Name: ACCEPTED", () => {
    const name = "CKBuilder Việt Nam";

    const binary = BuilderProfile.encode({
        ...sampleProfile,
        name: Buffer.from(name, "utf8")
    });

    const result = validateProfile(binary);

    assert.equal(
        Buffer.from(bytesFrom(result.name)).toString("utf8"),
        name
    );
});

console.log("\n=== Invalid Profile Tests ===");

test("Empty Binary: REJECTED", () => {
    assert.throws(
        () => validateProfile(Buffer.alloc(0)),
        /Invalid header length/
    );
});

test("Truncated Binary: REJECTED", () => {
    assert.throws(
        () => validateProfile(original.subarray(0, 30)),
        /Invalid total size/
    );
});

test("Invalid Total Size: REJECTED", () => {
    assert.throws(
        () => validateProfile(modify(0, 999)),
        /Invalid total size/
    );
});

test("Invalid Field Offset: REJECTED", () => {
    assert.throws(
        () => validateProfile(modify(8, 999)),
        /Invalid field offsets/
    );
});

test("Invalid Name Length: REJECTED", () => {
    assert.throws(
        () => validateProfile(modify(32, 999)),
        /Invalid name length/
    );
});

test("Invalid Active Value: REJECTED", () => {
    const binary = Buffer.from(original);
    binary[45] = 2;

    assert.throws(
        () => validateProfile(binary),
        /Invalid active value/
    );
});

test("Trailing Bytes: REJECTED", () => {
    const binary = Buffer.concat([
        original,
        Buffer.from([0xff])
    ]);

    assert.throws(
        () => validateProfile(binary),
        /Invalid total size/
    );
});

console.log("\n=== Final Verification ===");
console.log("Total Tests:", passed + failed);
console.log("Passed:", passed);
console.log("Failed:", failed);
console.log(
    "Validation Result:",
    failed === 0 && passed === 10 ? "SUCCESS" : "FAILED"
);

if (failed !== 0 || passed !== 10) {
    process.exitCode = 1;
}
