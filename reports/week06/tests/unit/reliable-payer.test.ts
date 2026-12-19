// MOCK TESTS: every node here is a scripted fake (MockNode or an inline stub), not Fiber.
// They cover network situations that a devnet cannot produce on demand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RpcTimeoutError } from "../../shared/rpc.js";
import { MockNode, mockInvoice } from "../../04_payment_reliability/src/mock-node.js";
import { classifyFailure, ReliablePayer, type PayerNode } from "../../04_payment_reliability/src/reliable-payer.js";

const fast = { retryDelayMs: 5, pollMs: 5, settleWaitMs: 100 };
const INVOICE = "fibd1mockinvoice";

test("[MOCK] send times out after the node accepted: status check finds it, no second send", async () => {
  const node = new MockNode(["timeout-after-accept"], ["Inflight", "Success"]);
  const report = await new ReliablePayer(node, fast).payInvoice(INVOICE);
  assert.equal(report.result.outcome, "PAID");
  assert.equal(node.sendCalls, 1);
});

test("[MOCK] send times out before the node saw it: status is 'not found', so it is resent once", async () => {
  const node = new MockNode(["timeout-before-accept", "accept"], ["Success"]);
  const report = await new ReliablePayer(node, fast).payInvoice(INVOICE);
  assert.equal(report.result.outcome, "PAID");
  assert.equal(node.sendCalls, 2);
});

test("[MOCK] payment stuck Inflight is reported PENDING and never resent", async () => {
  const node = new MockNode(["accept"], ["Inflight"]);
  const payer = new ReliablePayer(node, fast);
  assert.equal((await payer.payInvoice(INVOICE)).result.outcome, "PENDING");
  assert.equal((await payer.payInvoice(INVOICE)).result.outcome, "PENDING");
  assert.equal(node.sendCalls, 1);
});

test("[MOCK] route failure is not retried", async () => {
  const node = new MockNode(["fail", "accept"]);
  const report = await new ReliablePayer(node, fast).payInvoice(INVOICE);
  assert.equal(report.result.outcome, "FAILED");
  assert.equal(report.result.outcome === "FAILED" && report.result.kind, "NO_ROUTE");
  assert.equal(node.sendCalls, 1);
});

test("[MOCK] status check times out every time: gives up without sending", async () => {
  let sends = 0;
  const node: PayerNode = {
    parseInvoice: async () => mockInvoice(),
    getPayment: async () => { throw new RpcTimeoutError("mock://", "get_payment", 1); },
    sendPayment: async () => { sends++; throw new Error("must not be called"); },
  };
  const report = await new ReliablePayer(node, { ...fast, maxAttempts: 3 }).payInvoice(INVOICE);
  assert.equal(report.result.outcome, "FAILED");
  assert.equal(report.attempts, 3);
  assert.equal(sends, 0);
});

test("[MOCK] concurrent calls for one invoice share a single send", async () => {
  const node = new MockNode(["accept", "accept"], ["Inflight", "Success"]);
  const payer = new ReliablePayer(node, fast);
  const [a, b] = await Promise.all([payer.payInvoice(INVOICE), payer.payInvoice(INVOICE)]);
  assert.equal(a, b);
  assert.equal(node.sendCalls, 1);
});

test("[MOCK] expired invoice is refused before any RPC send", async () => {
  const node = new MockNode([]);
  node.parseInvoice = async () => ({ ...mockInvoice(), data: { ...mockInvoice().data, timestamp: "0x1", attrs: [{ expiry_time: "0x1" }] } });
  const report = await new ReliablePayer(node, fast).payInvoice(INVOICE);
  assert.equal(report.result.outcome === "FAILED" && report.result.kind, "INVOICE_EXPIRED");
  assert.equal(node.sendCalls, 0);
});

test("fnn error messages are classified", () => {
  assert.equal(classifyFailure("Send payment error: Failed to build route, PathFind error: no path found"), "NO_ROUTE");
  assert.equal(classifyFailure("Failed to build route, Insufficient balance: max outbound liquidity 4200000000 is insufficient"), "INSUFFICIENT_LIQUIDITY");
  assert.equal(classifyFailure('Failed to validate payment request: "invoice is expired"'), "INVOICE_EXPIRED");
  assert.equal(classifyFailure("TemporaryChannelFailure"), "PAYMENT_FAILED");
});
