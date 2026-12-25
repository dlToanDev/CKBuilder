import { describe, expect, it } from "vitest";
import { isLoopback, loadConfig } from "../../src/config/config.js";
import {
  ckbToShannons, classifyFailure, decodeInvoice, estimateRouteFee, forwardFee, invoiceAmount, invoiceDescription, invoiceExpiresAt,
  RpcConnectionError, RpcResponseError, RpcTimeoutError, shannonsToCkb, type Invoice,
} from "../../src/fiber/week06.js";
import { classifyError, GatewayError } from "../../src/gateway/errors.js";
import { canonicalJson, hashClientKey, hashPayload, newRequestId } from "../../src/payments/binding.js";
import { canTransition, assertTransition } from "../../src/payments/state-machine.js";
import { Catalog, parsePrice } from "../../src/services/catalog.js";
import { REQUEST_STATUSES } from "../../src/types/domain.js";

describe("amounts and prices", () => {
  it.each([["0.01", 1_000_000n], ["0.00000001", 1n], ["1", 100_000_000n], ["90071992.54740993", 9_007_199_254_740_993n]])(
    "converts %s CKB exactly both ways", (ckb, shannons) => {
      expect(ckbToShannons(ckb)).toBe(shannons);
      expect(shannonsToCkb(shannons)).toBe(ckb);
    });
  it.each(["", "-1", "1e3", "0.000000001", "abc"])("rejects the amount %j", (text) => {
    expect(() => ckbToShannons(text)).toThrow();
  });
  it("accepts a normal price and refuses zero, too high and malformed ones", () => {
    expect(parsePrice("x", "0.05")).toBe(5_000_000n);
    for (const bad of ["0", "10.00000001", "free"]) expect(() => parsePrice("x", bad)).toThrow(/x/);
  });
  it("builds the catalog from the configured prices", () => {
    const catalog = new Catalog(loadConfig({ PRICE_SHA256_HASH: "0.5" }).prices);
    expect(catalog.publicView().map((a) => a.priceShannons)).toEqual(["1000000", "2000000", "50000000", "5000000"]);
  });
});

describe("routing fees", () => {
  it("rounds up to a whole shannon", () => {
    expect(forwardFee(1_000_000n, 1000n)).toBe(1000n);
    expect(forwardFee(1_000_001n, 1000n)).toBe(1001n);
    expect(forwardFee(1n, 1000n)).toBe(1n);
  });
  it("adds one fee per forwarding node", () => {
    expect(estimateRouteFee(1_000_000n, [1000n])).toBe(1000n);
    expect(estimateRouteFee(1_000_000n, [])).toBe(0n);
  });
});

describe("request binding", () => {
  it("ignores key order but not values, array order or the API", () => {
    expect(hashPayload("unit-converter", { a: 1, b: [1, 2] })).toBe(hashPayload("unit-converter", { b: [1, 2], a: 1 }));
    expect(hashPayload("unit-converter", { b: [2, 1], a: 1 })).not.toBe(hashPayload("unit-converter", { a: 1, b: [1, 2] }));
    expect(hashPayload("sha256-hash", { a: 1 })).not.toBe(hashPayload("text-analytics", { a: 1 }));
  });
  it("writes canonical JSON that still parses to the same value", () => {
    const value = { z: "é\n", a: { d: null, c: [true, { y: 1, x: 2 }] } };
    expect(canonicalJson(value)).toBe('{"a":{"c":[true,{"x":2,"y":1}],"d":null},"z":"é\\n"}');
    expect(JSON.parse(canonicalJson(value))).toEqual(value);
  });
  it("makes unique request IDs and never exposes the client key in its hash", () => {
    expect(new Set(Array.from({ length: 500 }, newRequestId)).size).toBe(500);
    expect(hashClientKey("my-secret-client-key")).not.toContain("secret");
  });
});

describe("payment state machine", () => {
  it("allows the whole normal path", () => {
    const path = ["CREATED", "PAYMENT_REQUIRED", "PAYMENT_PENDING", "PAID", "EXECUTING", "COMPLETED"] as const;
    for (let i = 1; i < path.length; i++) expect(canTransition(path[i - 1], path[i])).toBe(true);
  });
  it("never runs an API that is not paid, and never leaves a final state", () => {
    expect(REQUEST_STATUSES.filter((s) => canTransition(s, "EXECUTING"))).toEqual(["PAID", "EXECUTION_FAILED"]);
    for (const next of REQUEST_STATUSES) {
      expect(canTransition("COMPLETED", next)).toBe(false);
      expect(canTransition("EXPIRED", next)).toBe(false);
    }
  });
  it("reports an illegal move as INVALID_STATE", () => {
    expect(() => assertTransition("PAYMENT_REQUIRED", "COMPLETED")).toThrow(expect.objectContaining({ code: "INVALID_STATE", status: 409 }));
  });
});

describe("invoice parsing", () => {
  const invoice = (secondsAgo: number, expiry = 600): Invoice => ({
    currency: "Fibd",
    amount: "0xf4240",
    data: {
      timestamp: `0x${(Date.now() - secondsAgo * 1000).toString(16)}`,
      payment_hash: `0x${"ab".repeat(32)}`,
      attrs: [{ description: "fiber-api-pay req_1" }, { expiry_time: `0x${expiry.toString(16)}` }],
    },
  });
  it("reads the amount, description and expiry time", () => {
    const parsed = invoice(0);
    expect(invoiceAmount(parsed)).toBe(1_000_000n);
    expect(invoiceDescription(parsed)).toBe("fiber-api-pay req_1");
    expect(invoiceExpiresAt(parsed)! - Date.now()).toBeGreaterThan(590_000);
  });
  it("rejects expired, foreign and malformed invoices", async () => {
    const node = { parseInvoice: async () => invoice(601) };
    await expect(decodeInvoice(node, "fibd1000000abc")).rejects.toMatchObject({ code: "INVOICE_EXPIRED" });
    await expect(decodeInvoice(node, "fibb1000000abc")).rejects.toMatchObject({ code: "INVALID_INVOICE" });
    await expect(decodeInvoice(node, "lnbc1")).rejects.toMatchObject({ code: "INVALID_INVOICE" });
  });
});

describe("error classification", () => {
  it("tells an unreachable, a silent and a refusing node apart", () => {
    const url = "http://127.0.0.1:8303";
    expect(classifyError(new RpcConnectionError(url, "ECONNREFUSED")).code).toBe("FIBER_UNAVAILABLE");
    expect(classifyError(new RpcTimeoutError(url, "get_invoice", 5)).status).toBe(504);
    expect(classifyError(new RpcResponseError("new_invoice", -32000, "bad")).code).toBe("FIBER_REJECTED");
    expect(classifyError(new RpcConnectionError(url, "x")).message).not.toContain("8303");
  });
  it("hides details of unexpected errors and keeps gateway errors", () => {
    expect(classifyError(new Error("secret path /home")).message).toBe("Unexpected gateway error");
    const own = new GatewayError("NOT_FOUND", "x");
    expect(classifyError(own)).toBe(own);
  });
  it("names payment failures", () => {
    expect(classifyFailure("Insufficient balance: max outbound")).toBe("INSUFFICIENT_LIQUIDITY");
    expect(classifyFailure("PathFind error: no path found")).toBe("NO_ROUTE");
  });
});

describe("configuration", () => {
  it("is local with the demo payer on by default", () => {
    expect(loadConfig({})).toMatchObject({ host: "127.0.0.1", port: 3070, demoPayerEnabled: true });
  });
  it.each([{ HOST: "0.0.0.0" }, { APP_ENV: "staging" }, { FIBER_TOAN3_RPC: "http://192.168.1.4:8303" }, { DEMO_PAYER_ENABLED: "false" }])(
    "turns the demo payer off for %j", (env) => {
      expect(loadConfig({ ...env }).demoPayerEnabled).toBe(false);
    });
  it("rejects broken values and recognises loopback names", () => {
    expect(() => loadConfig({ PORT: "abc" })).toThrow(/PORT/);
    expect(["localhost", "127.0.0.1", "[::1]", "127.evil.example", "10.0.0.1"].map(isLoopback)).toEqual([true, true, true, false, false]);
  });
});
