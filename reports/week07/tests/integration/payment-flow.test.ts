import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Harness, TEXT } from "./harness.js";

let h: Harness;
beforeEach(async () => void (h = await Harness.start()));
afterEach(() => h.stop());

describe("[FAKE NODE] HTTP 402 workflow", () => {
  it("answers an unpaid request with 402, an invoice and no result", async () => {
    const { status, body } = await h.textStats();
    expect(status).toBe(402);
    expect(body).toMatchObject({ error: "PAYMENT_REQUIRED", api: "text-analytics", amountCkb: "0.01", amountShannons: "1000000" });
    expect(body.requestId).toMatch(/^req_[0-9a-f]{24}$/);
    expect(body.paymentHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(Date.parse(body.expiresAt)).toBeGreaterThan(Date.now());
    expect(body).not.toHaveProperty("result");
  });

  it("issues a client key when the client sends none", async () => {
    const { body } = await h.call("POST", "/api/v1/text-stats", TEXT);
    expect(body.clientKey).toMatch(/^ck_/);
    const retry = await h.textStats({ "X-Request-Id": body.requestId }, TEXT, body.clientKey);
    expect(retry.body.requestId).toBe(body.requestId);
  });

  it("creates no request and no invoice for invalid input", async () => {
    const bad = await Promise.all([
      h.textStats({}, { text: "" }),
      h.textStats({}, { text: 5 }),
      h.textStats({}, { text: "ok", extra: true }),
      h.call("POST", "/api/v1/convert", { value: 1, from: "km", to: "kg" }),
      h.textStats({}, "{not json"),
    ]);
    expect(bad.map((r) => r.status)).toEqual([400, 400, 400, 400, 400]);
    expect(h.fiber.invoicesCreated).toBe(0);
    expect(h.count("SELECT COUNT(*) n FROM api_requests")).toBe(0);
  });

  it("never executes while unpaid, however often the client asks", async () => {
    const { body } = await h.textStats();
    for (let i = 0; i < 3; i++) expect((await h.textStats({ "X-Request-Id": body.requestId })).status).toBe(402);
    expect(h.count("SELECT COUNT(*) n FROM api_executions")).toBe(0);
    expect(h.fiber.invoicesCreated).toBe(1);
  });

  it("returns the real result after payment, and the stored one on a retry", async () => {
    const { body } = await h.textStats();
    const pay = await h.pay(body.requestId);
    expect(pay.body).toMatchObject({ outcome: "PAID", sends: 1, payment: { status: "PAID", merchantVerification: { verified: true, amountMatches: true } } });
    const first = await h.textStats({ "X-Request-Id": body.requestId, "X-Payment-Hash": body.paymentHash });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ status: "COMPLETED", replayed: false, result: { words: 3, characters: 17, lines: 1 } });
    expect(first.body.receipt).toMatchObject({ paymentHash: body.paymentHash, amountCkb: "0.01", feeCkb: "0.00001" });
    const again = await h.textStats({ "X-Request-Id": body.requestId });
    expect(again.body).toMatchObject({ replayed: true, result: first.body.result });
    expect(h.count("SELECT attempts n FROM api_executions")).toBe(1);
  });

  it("accepts a payment made from a wallet the gateway knows nothing about", async () => {
    const { body } = await h.textStats();
    h.fiber.payDirectly(body.paymentHash);
    const verified = await h.call("POST", `/api/payments/${body.requestId}/verify`, undefined, { "X-Client-Key": "test-client-key-alpha" });
    expect(verified.body).toMatchObject({ status: "PAID", payment: { source: "external" } });
    expect((await h.textStats({ "X-Request-Id": body.requestId })).status).toBe(200);
  });

  it("returns a complete receipt when the background check sees the payment first", async () => {
    const { body } = await h.textStats();
    h.fiber.payDirectly(body.paymentHash);
    h.fiber.detailsDelayMs = 100;
    const background = h.gateway.payments.checkOpenRequests();
    await expect.poll(() => h.gateway.store.getRequest(body.requestId)!.status, { interval: 2 }).toBe("PAID");
    const done = await h.textStats({ "X-Request-Id": body.requestId });
    await background;
    expect(done.body.receipt).toMatchObject({ feeCkb: "0.00001", durationMs: expect.any(Number) });
  });

  it("charges each API its own price and runs all four", async () => {
    const cases = [
      ["/api/v1/text-stats", TEXT, "1000000", { words: 3 }],
      ["/api/v1/json-format", { json: "[1,2]", indent: 0 }, "2000000", { valid: true, formatted: "[1,2]" }],
      ["/api/v1/hash", { data: "abc" }, "3000000", { hash: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" }],
      ["/api/v1/convert", { value: 1, from: "km", to: "m" }, "5000000", { result: 1000 }],
    ] as const;
    for (const [path, body, shannons, result] of cases) {
      const key = { "X-Client-Key": "test-client-key-alpha" };
      const quote = await h.call("POST", path, body, key);
      expect(quote.body.amountShannons).toBe(shannons);
      await h.pay(quote.body.requestId);
      const done = await h.call("POST", path, body, { ...key, "X-Request-Id": quote.body.requestId });
      expect(done.body.result).toMatchObject(result);
    }
  });
});

describe("[FAKE NODE] dashboard", () => {
  it("shows zeros and nulls, not sample data, when nothing happened", async () => {
    const { body } = await h.call("GET", "/api/dashboard/stats");
    expect(body).toMatchObject({ totalRequests: 0, paidRequests: 0, revenueCkb: "0", averageSettlementMs: null, paymentSuccessRate: null, routingFeesCkb: null });
    expect((await h.call("GET", "/api/transactions")).body.items).toEqual([]);
  });

  it("counts exactly what the database holds", async () => {
    const one = await h.textStats();
    await h.pay(one.body.requestId);
    await h.textStats();
    const { body } = await h.call("GET", "/api/dashboard/stats");
    expect(body).toMatchObject({ totalRequests: 2, paidRequests: 1, awaitingPayment: 1, revenueCkb: "0.01", routingFeesCkb: "0.00001", paymentSuccessRate: 1 });
    const activity = await h.call("GET", "/api/dashboard/activity?range=1h");
    expect(activity.body.series.reduce((n: number, b: { paid: number; unpaid: number }) => n + b.paid + b.unpaid, 0)).toBe(2);
    expect(activity.body.usage[0]).toEqual({ api: "text-analytics", requests: 2, paid: 1 });
  });

  it("filters, searches and pages transactions", async () => {
    const paid = await h.textStats();
    await h.pay(paid.body.requestId);
    await h.textStats();
    await h.textStats();
    const get = async (query: string) => (await h.call("GET", `/api/transactions?${query}`)).body;
    expect((await get("status=PAID")).items.map((i: { requestId: string }) => i.requestId)).toEqual([paid.body.requestId]);
    expect((await get("api=sha256-hash")).total).toBe(0);
    expect((await get(`search=${paid.body.paymentHash.slice(0, 20)}`)).total).toBe(1);
    expect((await get("search=%25")).total).toBe(0);
    expect(await get("pageSize=2&page=2")).toMatchObject({ total: 3, pages: 2, items: [{}] });
    expect((await h.call("GET", "/api/transactions?status=NOPE")).status).toBe(400);
  });

  it("does not leak the result, the payload or the client key in transaction details", async () => {
    const { body } = await h.textStats();
    await h.pay(body.requestId);
    await h.textStats({ "X-Request-Id": body.requestId });
    const text = JSON.stringify((await h.call("GET", `/api/transactions/${body.requestId}`)).body);
    expect(text).toContain("EXECUTION_COMPLETED");
    for (const secret of ["hello fiber", "test-client-key", '"words"', "owner_hash"]) expect(text).not.toContain(secret);
  });
});
