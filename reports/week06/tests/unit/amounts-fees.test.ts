// Offline unit tests: no Fiber node involved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ckbToShannons, fromHex, shannonsToCkb, toHex } from "../../shared/amounts.js";
import { estimateRouteFee, forwardFee } from "../../03_liquidity_fees/src/fees.js";

test("CKB <-> shannons conversion is exact", () => {
  assert.equal(ckbToShannons("10"), 1_000_000_000n);
  assert.equal(ckbToShannons("0.00000001"), 1n);
  assert.equal(ckbToShannons("1901.12345678"), 190_112_345_678n);
  assert.equal(shannonsToCkb(1_001_000_000n), "10.01");
  assert.equal(shannonsToCkb(190_100_000_000n), "1901");
  assert.equal(shannonsToCkb(-1_000_000n), "-0.01");
});

test("invalid CKB amounts are rejected", () => {
  for (const bad of ["", "abc", "-1", "1.123456789", "1e3", "1,5"]) {
    assert.throws(() => ckbToShannons(bad), /Invalid CKB amount/, bad);
  }
});

test("hex encoding matches Fiber RPC values", () => {
  assert.equal(toHex(1_000_000_000n), "0x3b9aca00");
  assert.equal(fromHex("0x956257100"), 40_100_000_000n); // 401 CKB seen on the old network
  assert.equal(fromHex(null), 0n);
  assert.throws(() => fromHex("12"));
});

test("forward fee rounds up like fnn's fee.rs", () => {
  assert.equal(forwardFee(1_000_000_000n, 1000n), 1_000_000n); // 10 CKB at 0.1% = 0.01 CKB
  assert.equal(forwardFee(1n, 1000n), 1n); // 0.001 shannon rounds up to 1
  assert.equal(forwardFee(999n, 1000n), 1n);
  assert.equal(forwardFee(1_000_000n, 0n), 0n);
});

test("route fee is computed backwards from the receiver", () => {
  // One intermediate hop (Bob): fee on the 10 CKB Charlie receives
  assert.equal(estimateRouteFee(1_000_000_000n, [1000n]), 1_000_000n);
  // Two intermediate hops: the first hop also charges on the second hop's fee
  // hop2: ceil(1_000_000_000 * 2000 / 1e6) = 2_000_000; hop1: ceil(1_002_000_000 * 1000 / 1e6) = 1_002_000
  assert.equal(estimateRouteFee(1_000_000_000n, [1000n, 2000n]), 3_002_000n);
  // Direct payment: no intermediate hops, no fee
  assert.equal(estimateRouteFee(1_000_000_000n, []), 0n);
});
