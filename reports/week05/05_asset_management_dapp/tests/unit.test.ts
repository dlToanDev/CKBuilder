import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ccc } from "@ckb-ccc/core";

import { MAX_U128, decodeUdtAmount, encodeUdtAmount, formatCkb, formatUnits, parseRecipient, parseUnits } from "../src/services/format";
import { toSafeContent, validateSporeInput } from "../src/services/spore";
import { classify, occupiedBytes } from "../src/services/assets";
import { groupTokens, KNOWN_TOKENS } from "../src/services/tokens";
import {
  absoluteEpochSince, daoOccupiedCapacity, decodeDaoData, encodeWithdrawData, epochReached, maximumWithdraw, minimalSinceEpoch,
} from "../src/services/dao-math";
import { canStart } from "../src/state/txFlow";
import { ALLOWED_ACCOUNTS, checkRequest } from "../server/devwallet";
import { SCRIPTS } from "../src/services/client";

const lock = ccc.Script.from({ codeHash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8", hashType: "type", args: "0x" + "11".repeat(20) });
const DAO = "0x82d76d1b75fe2fd9a27dfbaa65a039221a380d76c926f378d3f81cf3e7e13f2e" as ccc.Hex;

function cell(type: ccc.ScriptLike | undefined, data: ccc.HexLike, capacity = ccc.fixedPointFrom(200)) {
  return ccc.Cell.from({ outPoint: { txHash: "0x" + "ab".repeat(32), index: 0 }, cellOutput: { lock, type, capacity }, outputData: data });
}

test("parseUnits: exact integer conversion, no floating point", () => {
  assert.equal(parseUnits("1", 8), 100_000_000n);
  assert.equal(parseUnits("0.1", 8), 10_000_000n);
  assert.equal(parseUnits("123456789.12345678", 8), 12_345_678_912_345_678n);
  assert.equal(parseUnits(" 25 ", 8), 2_500_000_000n);
});

test("parseUnits rejects malformed, negative, scientific and overflowing input", () => {
  for (const bad of ["", "-1", "1e3", "0x10", "1.2.3", "abc", ".5", "NaN", "Infinity", "1,000"]) {
    assert.throws(() => parseUnits(bad, 8), `${bad} should be rejected`);
  }
  assert.throws(() => parseUnits("0.000000001", 8), /At most 8 decimal places/);
  assert.throws(() => parseUnits((MAX_U128 + 1n).toString(), 0), /uint128/);
  assert.equal(parseUnits(MAX_U128.toString(), 0), MAX_U128);
});

test("formatUnits / formatCkb round-trip bigint values beyond Number precision", () => {
  const big = 2n ** 100n + 12345n;
  assert.equal(parseUnits(formatUnits(big, 8).replace(/,/g, ""), 8), big);
  assert.equal(formatCkb(10_000_473_402n), "100.00473402 CKB");
  assert.equal(formatUnits(0n, 8), "0");
});

test("UDT amount encoding is 16-byte little-endian uint128", () => {
  const enc = encodeUdtAmount(1n);
  assert.equal(enc, "0x01" + "00".repeat(15));
  assert.equal(decodeUdtAmount(encodeUdtAmount(MAX_U128)), MAX_U128);
  assert.throws(() => encodeUdtAmount(-1n));
  assert.throws(() => encodeUdtAmount(MAX_U128 + 1n));
  // xUDT may carry extension data after the amount: only the first 16 bytes count
  assert.equal(decodeUdtAmount(encodeUdtAmount(42n) + "deadbeef"), 42n);
});

test("parseRecipient rejects Mainnet and malformed addresses", async () => {
  const client = new ccc.ClientPublicTestnet({ url: "http://127.0.0.1:1" });
  await assert.rejects(parseRecipient(client, "ckb1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgdl92j7574rgmc4w3x00y93kk6g3lggqq23mmmd"), /Mainnet/i);
  await assert.rejects(parseRecipient(client, "ckt1invalid"));
  await assert.rejects(parseRecipient(client, ""));
  const ok = await parseRecipient(client, "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgdl92j7574rgmc4w3x00y93kk6g3lggqq23mmmd");
  assert.equal(ok.script.args, "0x0df9552f53d51a378aba267bc858dada447e8400");
});

test("Spore content is rendered as inert text; scripts/SVG never become markup", () => {
  const xss = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  const t = toSafeContent("text/html", new TextEncoder().encode(xss));
  assert.equal(t.kind, "text");
  assert.equal(t.kind === "text" && t.text, xss); // rendered via React text node, so escaped
  const svg = toSafeContent("image/svg+xml", new TextEncoder().encode("<svg onload=alert(1)/>"));
  assert.equal(svg.kind, "binary");
  const ctrl = toSafeContent("text/plain", new Uint8Array([0x41, 0x00, 0x1b, 0x42]));
  assert.equal(ctrl.kind === "text" && ctrl.text, "A��B");
  const png = toSafeContent("image/png", new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  assert.ok(png.kind === "image" && png.dataUrl.startsWith("data:image/png;base64,"));
  const huge = toSafeContent("image/png", new Uint8Array(600 * 1024));
  assert.equal(huge.kind, "binary");
});

test("Spore mint form validation", () => {
  assert.doesNotThrow(() => validateSporeInput("text/plain", "hello"));
  assert.throws(() => validateSporeInput("text/plain", ""), /EmptyContent/);
  assert.throws(() => validateSporeInput("image/png", "x"), /text/);
  assert.throws(() => validateSporeInput("not a mime", "x"), /MIME/);
  assert.throws(() => validateSporeInput("text/plain", "x".repeat(3000)), /2 KB/);
});

test("Cell classification and occupied capacity", () => {
  const xudt = SCRIPTS.xudt();
  const sudt = SCRIPTS.sudt();
  const daoType = { codeHash: DAO, hashType: "type" as const, args: "0x" };
  assert.equal(classify(cell(undefined, "0x"), DAO), "plain");
  assert.equal(classify(cell({ codeHash: sudt.codeHash, hashType: sudt.hashType, args: "0x" + "22".repeat(32) }, encodeUdtAmount(5n)), DAO), "sudt");
  assert.equal(classify(cell({ codeHash: xudt.codeHash, hashType: xudt.hashType, args: "0x" + "22".repeat(36) }, encodeUdtAmount(5n)), DAO), "xudt");
  assert.equal(classify(cell(daoType, "0x0000000000000000"), DAO), "dao-deposit");
  assert.equal(classify(cell(daoType, encodeWithdrawData(16629n)), DAO), "dao-withdrawing");
  assert.equal(classify(cell(undefined, "0x1234"), DAO), "other");
  assert.equal(occupiedBytes(cell(undefined, "0x")), 61);
  assert.equal(occupiedBytes(cell(daoType, "0x0000000000000000")), 102);
});

test("Token grouping is keyed by type-script hash, sums amounts as bigint", () => {
  const xudt = SCRIPTS.xudt();
  const t1 = { codeHash: xudt.codeHash, hashType: xudt.hashType, args: "0x" + "33".repeat(32) + "00000000" };
  const t2 = { ...t1, args: "0x" + "44".repeat(32) + "00000000" };
  const cells = [cell(t1, encodeUdtAmount(MAX_U128 / 4n)), cell(t1, encodeUdtAmount(MAX_U128 / 4n)), cell(t2, encodeUdtAmount(7n))].map(c => ({
    cell: c, kind: "xudt" as const, capacity: c.cellOutput.capacity, occupied: ccc.fixedPointFrom(occupiedBytes(c)),
  }));
  const groups = groupTokens(cells);
  assert.equal(groups.length, 2);
  const g1 = groups.find(g => g.typeHash === ccc.Script.from(t1).hash())!;
  assert.equal(g1.amount, (MAX_U128 / 4n) * 2n);
  assert.equal(g1.cells, 2);
  assert.equal(g1.meta, undefined, "unknown token must not get a symbol");
  assert.equal(KNOWN_TOKENS["0xd04517678412232755c04cdd05e6738864952271878f52ed51d558f812a8f3aa"].symbol, "DEMO");
});

test("DAO math (RFC 0023 example) and withdraw data", () => {
  const since = minimalSinceEpoch({ number: 2n, index: 648n, length: 1677n }, { number: 47n, index: 382n, length: 1605n });
  assert.deepEqual(since, { number: 182n, index: 648n, length: 1677n });
  assert.equal(absoluteEpochSince(since), 0x2006_8d02_8800_00b6n);
  assert.ok(!epochReached({ number: 182n, index: 647n, length: 1677n }, since));
  assert.ok(epochReached({ number: 182n, index: 648n, length: 1677n }, since));
  assert.deepEqual(decodeDaoData(encodeWithdrawData(16629n)), { kind: "withdrawing", depositBlockNumber: 16629n });
  assert.equal(daoOccupiedCapacity().shannons, ccc.fixedPointFrom(102));
  const m = maximumWithdraw(ccc.fixedPointFrom(10_000), ccc.fixedPointFrom(102), 10_000_000_000_000_000n, 10_000_478_643_234_567n);
  assert.ok(m.max > ccc.fixedPointFrom(10_000) && m.compensation === m.max - ccc.fixedPointFrom(10_000));
});

test("Transaction flow allows only one transaction in flight", () => {
  assert.ok(canStart("idle") && canStart("committed") && canStart("failed"));
  for (const p of ["building", "review", "signing", "submitted"] as const) assert.ok(!canStart(p), p);
});

test("Dev wallet guard: allow-list and origin checks", () => {
  assert.deepEqual(ALLOWED_ACCOUNTS, [5, 6, 7, 8]);
  assert.equal(checkRequest(undefined, 8), undefined);
  assert.equal(checkRequest("http://127.0.0.1:5173", 5), undefined);
  assert.match(checkRequest("http://evil.example", 8)!, /Origin/);
  for (const a of [0, 1, 2, 3, 4, 9, "8", null]) assert.match(checkRequest(undefined, a)!, /allow-list/);
});

test("No private keys or secret material in frontend source", () => {
  const files: string[] = [];
  const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach(e => (e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name))));
  walk("src");
  for (const f of files.filter(f => /\.(ts|tsx|json)$/.test(f))) {
    const s = fs.readFileSync(f, "utf8");
    assert.ok(!/SignerCkbPrivateKey|privateKey|devnet-account-\d\.key|node:fs/.test(s), `${f} must not touch keys`);
    assert.ok(!/dangerouslySetInnerHTML|innerHTML\s*=/.test(s), `${f} must not inject HTML`);
  }
});
