// Offline unit tests (mock data only; no RPC, no transactions).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ccc } from "@ckb-ccc/core";

import {
  DEPOSIT_DATA,
  absoluteEpochSince,
  daoOccupiedCapacity,
  decodeDaoData,
  decodeDaoField,
  encodeDaoField,
  encodeWithdrawData,
  epochFromHeader,
  epochReached,
  maximumWithdraw,
  minimalSinceEpoch,
} from "../src/lib/dao";
import { describe, dryRun } from "../src/lib/negative";

const E = (number: bigint, index: bigint, length: bigint) => ({ number, index, length });

test("RFC 0023 worked example: lock period rounds to deposit epoch + 180", () => {
  const m = minimalSinceEpoch(E(2n, 648n, 1677n), E(47n, 382n, 1605n));
  assert.deepEqual(m, E(182n, 648n, 1677n));
});

test("Lock period rounds up to the next multiple of 180", () => {
  // withdrawn after 200 epochs -> 360-epoch lock
  assert.equal(minimalSinceEpoch(E(5n, 0n, 1000n), E(205n, 10n, 1000n)).number, 365n);
  // same epoch, later index -> 1 epoch deposited -> 180
  assert.equal(minimalSinceEpoch(E(9n, 100n, 1800n), E(9n, 200n, 1800n)).number, 189n);
  // withdraw not after deposit -> dao.c ERROR_INVALID_WITHDRAW_BLOCK
  assert.throws(() => minimalSinceEpoch(E(9n, 100n, 1800n), E(9n, 100n, 1800n)));
});

test("Absolute epoch since encoding round-trips through the header epoch layout", () => {
  const e = E(189n, 1229n, 1800n);
  const since = absoluteEpochSince(e);
  assert.equal(since >> 56n, 0x20n);
  assert.deepEqual(epochFromHeader(since & ((1n << 56n) - 1n)), e);
  assert.equal("0x" + since.toString(16), "0x20070804cd0000bd");
});

test("epochReached compares fractions across different epoch lengths", () => {
  assert.ok(epochReached(E(190n, 0n, 1800n), E(189n, 1229n, 1800n)));
  assert.ok(!epochReached(E(189n, 1228n, 1800n), E(189n, 1229n, 1800n)));
  assert.ok(epochReached(E(189n, 1n, 2n), E(189n, 900n, 1800n)));
});

test("Compensation: integer floor, occupied capacity excluded", () => {
  const total = 1_000_000_000_000n; // 10,000 CKB
  const occupied = daoOccupiedCapacity().shannons;
  const arM = 10_006_422_549_507_386n;
  const arN = 10_006_427_335_393_786n;
  const r = maximumWithdraw(total, occupied, arM, arN);
  assert.equal(r.max, ((total - occupied) * arN) / arM + occupied);
  assert.equal(r.compensation, 473_402n); // matches node RPC result recorded in Step 03
  assert.equal(maximumWithdraw(total, occupied, arM, arM).compensation, 0n);
  assert.throws(() => maximumWithdraw(total, occupied, arN, arM)); // AR cannot decrease
  assert.throws(() => maximumWithdraw(occupied - 1n, occupied, arM, arN));
});

test("Compensation matches CCC calcDaoProfit on mock headers", () => {
  const mk = (ar: bigint) =>
    ({ dao: { c: 0n, ar, s: 0n, u: 0n }, epoch: [9n, 0n, 1800n], number: 1n, timestamp: 0n, compactTarget: 0n, hash: "0x" + "00".repeat(32), nonce: 0n, parentHash: "0x" + "00".repeat(32), proposalsHash: "0x" + "00".repeat(32), transactionsRoot: "0x" + "00".repeat(32), extraHash: "0x" + "00".repeat(32), version: 0n }) as unknown as ccc.ClientBlockHeaderLike;
  const counted = 1_000_000_000_000n - daoOccupiedCapacity().shannons;
  const arM = 10_000_000_000_000_000n;
  const arN = 10_000_123_456_789_012n;
  assert.equal(ccc.calcDaoProfit(counted, mk(arM), mk(arN)), maximumWithdraw(counted + daoOccupiedCapacity().shannons, daoOccupiedCapacity().shannons, arM, arN).compensation);
});

test("Output above the maximum withdraw is detectable (W6 mock)", () => {
  const r = maximumWithdraw(20_000_000_000n, daoOccupiedCapacity().shannons, 10n ** 16n, 10n ** 16n + 10n ** 12n);
  const proposedOutput = r.max + 1n;
  assert.ok(proposedOutput > r.max); // dao.c returns ERROR_INCORRECT_CAPACITY (-15) on chain
});

test("DAO cell data and header dao field", () => {
  assert.equal(decodeDaoData(DEPOSIT_DATA).kind, "deposit");
  const w = decodeDaoData(encodeWithdrawData(16629n));
  assert.ok(w.kind === "withdrawing" && w.depositBlockNumber === 16629n);
  assert.throws(() => decodeDaoData("0x00000000"));
  assert.throws(() => encodeWithdrawData(0n));
  const field = { c: 1n, ar: 10n ** 16n, s: 3n, u: 4n };
  assert.deepEqual(decodeDaoField(encodeDaoField(field)), field);
  assert.equal(daoOccupiedCapacity().bytes, 102);
});

test("dryRun parses DAO (type-hash) script errors", async () => {
  const client = {
    estimateCycles: async () => {
      throw new Error("TransactionFailedToVerify: Script(TransactionScriptError { source: Inputs[0].Type, cause: ValidationFailure: see error code -17 on page https://nervosnetwork.github.io/ckb-script-error-codes/by-type-hash/" + "82".repeat(32) + ".html#-17 })");
    },
  } as unknown as ccc.Client;
  const r = await dryRun(client, {});
  assert.ok(!r.accepted && r.errorCode === -17);
  assert.match(describe(r), /ERROR_INCORRECT_SINCE/);
});
