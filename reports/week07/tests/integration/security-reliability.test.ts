import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CLIENT, Harness, OTHER_CLIENT, TEXT } from "./harness.js";

let h: Harness;
beforeEach(async () => void (h = await Harness.start()));
afterEach(() => h.stop());

const paidRequest = async () => {
  const { body } = await h.textStats();
  await h.pay(body.requestId);
  return body as { requestId: string; paymentHash: string };
};

describe("[FAKE NODE] replay protection", () => {
  it("does not let the payment for request A unlock request B", async () => {
    const a = await paidRequest();
    const b = (await h.textStats()).body;
    expect((await h.textStats({ "X-Request-Id": b.requestId })).status).toBe(402);
    const replay = await h.textStats({ "X-Request-Id": b.requestId, "X-Payment-Hash": a.paymentHash });
    expect(replay).toMatchObject({ status: 409, body: { error: "PAYMENT_HASH_MISMATCH" } });
  });

  it("refuses a paid request ID with another body or another API", async () => {
    const a = await paidRequest();
    const otherBody = await h.textStats({ "X-Request-Id": a.requestId }, { text: "something else" });
    const otherApi = await h.call("POST", "/api/v1/hash", { data: "x" }, { "X-Client-Key": CLIENT, "X-Request-Id": a.requestId });
    expect([otherBody.body.error, otherApi.body.error]).toEqual(["PAYLOAD_MISMATCH", "PAYLOAD_MISMATCH"]);
    expect(h.count("SELECT COUNT(*) n FROM api_executions")).toBe(0);
  });

  it("refuses another client, for the result, the status and the payment", async () => {
    const a = await paidRequest();
    const replies = [
      await h.textStats({ "X-Request-Id": a.requestId }, TEXT, OTHER_CLIENT),
      await h.call("GET", `/api/payments/${a.requestId}`, undefined, { "X-Client-Key": OTHER_CLIENT }),
      await h.pay(a.requestId, OTHER_CLIENT),
    ];
    expect(replies.map((r) => r.body.error)).toEqual(Array(3).fill("NOT_REQUEST_OWNER"));
  });

  it("stores a payment hash once only (database constraint)", async () => {
    const a = await paidRequest();
    const b = (await h.textStats()).body;
    const insert = h.gateway.db.prepare("INSERT INTO payments (payment_hash, request_id, source, status) VALUES (?, ?, 'external', 'SETTLED')");
    expect(() => insert.run(a.paymentHash, b.requestId)).toThrow(/UNIQUE/);
  });
});

describe("[FAKE NODE] payment verification", () => {
  it("rejects a paid invoice with the wrong amount", async () => {
    const { body } = await h.textStats();
    h.fiber.payDirectly(body.paymentHash);
    h.fiber.invoices.get(body.paymentHash)!.invoice.amount = "0x1";
    expect(await h.textStats({ "X-Request-Id": body.requestId })).toMatchObject({ status: 409, body: { error: "AMOUNT_MISMATCH" } });
    expect(h.count("SELECT COUNT(*) n FROM api_executions")).toBe(0);
  });

  it("rejects a paid invoice that names another request", async () => {
    const { body } = await h.textStats();
    h.fiber.payDirectly(body.paymentHash);
    h.fiber.invoices.get(body.paymentHash)!.invoice.data.attrs[0] = { description: "fiber-api-pay req_other" };
    expect((await h.textStats({ "X-Request-Id": body.requestId })).body.error).toBe("INVOICE_MISMATCH");
  });

  it("does not treat locked but unsettled funds as paid", async () => {
    const { body } = await h.textStats();
    h.fiber.invoices.get(body.paymentHash)!.status = "Received";
    expect(await h.textStats({ "X-Request-Id": body.requestId })).toMatchObject({ status: 402, body: { status: "PAYMENT_PENDING" } });
  });

  it("rejects an expired invoice, also for the demo payer", async () => {
    const { body } = await h.textStats();
    h.fiber.invoices.get(body.paymentHash)!.status = "Expired";
    expect(await h.textStats({ "X-Request-Id": body.requestId })).toMatchObject({ status: 410, body: { error: "INVOICE_EXPIRED" } });
    expect((await h.pay(body.requestId)).status).toBe(410);
    expect(h.fiber.sends).toBe(0);
  });
});

describe("[FAKE NODE] idempotency and concurrency", () => {
  it("returns the same request and invoice for a repeated Idempotency-Key", async () => {
    const key = { "Idempotency-Key": "order-1" };
    const first = await h.textStats(key);
    const second = await h.textStats(key);
    expect(second.body.requestId).toBe(first.body.requestId);
    expect(second.body.invoice).toBe(first.body.invoice);
  });

  it("refuses the same Idempotency-Key with another body, but allows it for another client", async () => {
    const key = { "Idempotency-Key": "order-1" };
    const first = await h.textStats(key);
    expect((await h.textStats(key, { text: "changed" })).body.error).toBe("IDEMPOTENCY_CONFLICT");
    const other = await h.textStats(key, TEXT, OTHER_CLIENT);
    expect(other.status).toBe(402);
    expect(other.body.requestId).not.toBe(first.body.requestId);
  });

  it("creates one invoice for 20 simultaneous requests with one key", async () => {
    const replies = await Promise.all(Array.from({ length: 20 }, () => h.textStats({ "Idempotency-Key": "burst" })));
    expect(new Set(replies.map((r) => r.body.requestId)).size).toBe(1);
    expect(h.fiber.invoicesCreated).toBe(1);
  });

  it("executes once for 20 simultaneous retries of a paid request", async () => {
    const a = await paidRequest();
    const replies = await Promise.all(Array.from({ length: 20 }, () => h.textStats({ "X-Request-Id": a.requestId })));
    expect(replies.every((r) => r.status === 200 && r.body.result.words === 3)).toBe(true);
    expect(replies.filter((r) => !r.body.replayed)).toHaveLength(1);
    expect(h.count("SELECT attempts n FROM api_executions")).toBe(1);
  });

  it("sends one payment for simultaneous pay calls, and none once paid", async () => {
    const { body } = await h.textStats();
    await Promise.all([h.pay(body.requestId), h.pay(body.requestId), h.pay(body.requestId)]);
    expect((await h.pay(body.requestId)).body.outcome).toBe("ALREADY_PAID");
    expect(h.fiber.sends).toBe(1);
  });
});

describe("[FAKE NODE] payment reliability", () => {
  it("does not pay twice when the reply to send_payment is lost", async () => {
    h.fiber.sendMode = "lost-reply";
    const { body } = await h.textStats();
    expect((await h.pay(body.requestId)).body.payment.status).toBe("PAID");
    expect(h.fiber.sends).toBe(1);
  });

  it("keeps an undecided payment pending and does not send it again", async () => {
    h.fiber.sendMode = "hang";
    const { body } = await h.textStats();
    expect((await h.pay(body.requestId)).body).toMatchObject({ outcome: "PENDING", payment: { status: "PAYMENT_PENDING" } });
    expect((await h.pay(body.requestId)).body.outcome).toBe("PENDING");
    expect(h.fiber.sends).toBe(1);
  });

  it("reports a missing route, then lets the same invoice be paid later", async () => {
    h.fiber.sendMode = "no-route";
    const { body } = await h.textStats();
    expect(await h.pay(body.requestId)).toMatchObject({ status: 502, body: { error: "NO_ROUTE" } });
    expect((await h.textStats({ "X-Request-Id": body.requestId })).body.status).toBe("PAYMENT_FAILED");
    h.fiber.sendMode = "pay";
    expect((await h.pay(body.requestId)).body.outcome).toBe("PAID");
  });

  it("answers 504 while the merchant node is silent and recovers with the same key", async () => {
    h.fiber.merchantDown = true;
    const key = { "Idempotency-Key": "while-down" };
    expect(await h.textStats(key)).toMatchObject({ status: 504, body: { error: "FIBER_TIMEOUT" } });
    h.fiber.merchantDown = false;
    expect((await h.textStats(key)).status).toBe(402);
    expect(h.count("SELECT COUNT(*) n FROM api_requests")).toBe(1);
  });
});

describe("[FAKE NODE] restart recovery", () => {
  it("keeps results and metrics", async () => {
    const a = await paidRequest();
    const before = await h.textStats({ "X-Request-Id": a.requestId });
    await h.restart();
    expect((await h.textStats({ "X-Request-Id": a.requestId })).body).toMatchObject({ replayed: true, result: before.body.result });
    expect((await h.call("GET", "/api/dashboard/stats")).body).toMatchObject({ paidRequests: 1, revenueCkb: "0.01" });
  });

  it("notices a payment that arrived while the gateway was down", async () => {
    const { body } = await h.textStats();
    h.fiber.payDirectly(body.paymentHash);
    await h.restart();
    expect(h.gateway.store.getRequest(body.requestId)!.status).toBe("PAID");
    // The real settlement moment is unknown, so no duration is made up.
    expect(h.gateway.store.getRecord(body.requestId)!.payment!.duration_ms).toBeNull();
  });

  it("finishes an execution that a crash cut off, without a new payment", async () => {
    const a = await paidRequest();
    expect(h.gateway.store.claimExecution(a.requestId)).toBe(true);
    expect((await h.textStats({ "X-Request-Id": a.requestId })).body.error).toBe("EXECUTION_IN_PROGRESS");
    expect(await h.restart()).toMatchObject({ interrupted: 1 });
    expect((await h.textStats({ "X-Request-Id": a.requestId })).body.result.words).toBe(3);
    expect(h.fiber.sends).toBe(1);
  });
});

describe("[FAKE NODE] HTTP hardening", () => {
  it("turns the demo payer off outside the local Devnet", async () => {
    const settings: Record<string, string>[] = [{ APP_ENV: "production" }, { DEMO_PAYER_ENABLED: "false" }, { FIBER_TOAN1_RPC: "http://10.0.0.5:8301" }];
    for (const env of settings) {
      await h.restart(env);
      const { body } = await h.textStats();
      expect(await h.pay(body.requestId)).toMatchObject({ status: 403, body: { error: "DEMO_PAYER_DISABLED" } });
    }
    expect(h.fiber.sends).toBe(0);
  });

  it("refuses a payment started by another website", async () => {
    const { body } = await h.textStats();
    const reply = await h.call("POST", "/api/demo/pay", { requestId: body.requestId }, { "X-Client-Key": CLIENT, Origin: "http://evil.example" });
    expect(reply).toMatchObject({ status: 403, body: { error: "FORBIDDEN_ORIGIN" } });
  });

  it("limits body size, content type and request rate", async () => {
    expect((await h.textStats({}, { text: "x".repeat(70_000) })).status).toBe(413);
    expect((await h.textStats({ "content-type": "text/plain" })).status).toBe(415);
    await h.restart({ RATE_LIMIT_API: "2" });
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await h.textStats()).status);
    expect(statuses).toEqual([402, 402, 429]);
  });

  it("answers unknown endpoints and requests with JSON 404", async () => {
    expect(await h.call("GET", "/api/nope")).toMatchObject({ status: 404, body: { error: "NOT_FOUND" } });
    expect(await h.call("GET", "/api/payments/req_x", undefined, { "X-Client-Key": CLIENT })).toMatchObject({ status: 404 });
  });
});
