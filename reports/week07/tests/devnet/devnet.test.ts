// REAL DEVNET TESTS. They need the Week 06 network and spend about 0.15 CKB of Toan1's
// channel balance per run. The gateway under test uses its own temporary database, so the
// demo data in data/ is not touched.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FiberApiPayClient } from "../../src/cli/client.js";
import { loadConfig, loadEnvFile, PROJECT_DIR } from "../../src/config/config.js";
import { readNetworkStatus } from "../../src/fiber/network-status.js";
import { createNodes } from "../../src/fiber/nodes.js";
import { ckbToShannons, fromHex, sleep } from "../../src/fiber/week06.js";
import { createApp } from "../../src/gateway/app.js";
import { createGateway, type Gateway } from "../../src/gateway/context.js";

loadEnvFile();
const dir = mkdtempSync(join(tmpdir(), "week07-devnet-"));
const env = { ...process.env, DATABASE_PATH: join(dir, "test.db"), LOG_LEVEL: "silent" };
const nodes = createNodes(loadConfig(env));
const open: { server: Server; gateway: Gateway }[] = [];
let baseUrl = "";
let gateway: Gateway;

async function startGateway(extra: Record<string, string> = {}) {
  const started = createGateway(loadConfig({ ...env, ...extra }));
  const server = createServer(createApp(started));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  open.push({ server, gateway: started });
  return { gateway: started, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const newClient = (url = baseUrl, max = "0.1") => new FiberApiPayClient({ baseUrl: url, payer: nodes.toan1, maxShannons: ckbToShannons(max) });

beforeAll(async () => {
  ({ gateway, url: baseUrl } = await startGateway());
});
afterAll(async () => {
  for (const { server, gateway: g } of open) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    g.db.close();
  }
  rmSync(dir, { recursive: true, force: true });
});

describe("[REAL DEVNET] infrastructure", () => {
  it("reaches all three Fiber nodes and the CKB node", async () => {
    const status = await readNetworkStatus(nodes);
    expect(status.nodes.map((n) => [n.name, n.online])).toEqual([["Toan1", true], ["Toan2", true], ["Toan3", true]]);
    expect(status.ckb.online).toBe(true);
  });

  it("has ready Toan1-Toan2 and Toan2-Toan3 channels with liquidity, and no Toan1-Toan3 channel", async () => {
    const status = await readNetworkStatus(nodes);
    expect(status).toMatchObject({ status: "operational", directToan1Toan3Channel: false });
    for (const channel of status.channels) {
      expect(channel.ready).toBe(true);
      expect(BigInt(channel.sides[0].outboundShannons)).toBeGreaterThan(ckbToShannons("1"));
    }
  });

  it("reports an unreachable network as unavailable, never as healthy", async () => {
    const dead = "http://127.0.0.1:9";
    const { url } = await startGateway({ DATABASE_PATH: join(dir, "dead.db"), FIBER_TOAN1_RPC: dead, FIBER_TOAN2_RPC: dead, FIBER_TOAN3_RPC: dead, CKB_RPC: dead });
    const [health, network] = await Promise.all([fetch(`${url}/health`), fetch(`${url}/api/network/status`)]);
    expect([health.status, network.status]).toEqual([503, 503]);
    expect(await health.json()).toMatchObject({ status: "unhealthy", checks: { merchantNode: false } });
    await expect(newClient(url).send("/api/v1/hash", { data: "x" })).rejects.toMatchObject({ code: "FIBER_UNAVAILABLE" });
  });
});

describe("[REAL DEVNET] payments", () => {
  it("creates a real invoice on Toan3's node for the exact price", async () => {
    const reply = await newClient().send("/api/v1/text-stats", { text: "devnet" });
    if (!("quote" in reply)) throw new Error("expected 402");
    const invoice = await nodes.toan3.getInvoice(reply.quote.paymentHash);
    expect(invoice.status).toBe("Open");
    expect(fromHex(invoice.invoice.amount)).toBe(1_000_000n);
    expect(invoice.invoice.data.attrs[0].description).toContain(reply.quote.requestId);
  });

  it("pays through Toan2, verifies on Toan3's node and returns the API result", async () => {
    const client = newClient();
    const done = await client.call("/api/v1/hash", { data: "abc" });
    expect(done.result).toMatchObject({ hash: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" });
    expect(done.receipt).toMatchObject({ amountCkb: "0.03", feeCkb: "0.00003", route: ["Toan1", "Toan2", "Toan3"] });
    expect(done.receipt.durationMs).toBeGreaterThan(0);
    expect((await nodes.toan3.getInvoice(done.receipt.paymentHash)).status).toBe("Paid");
    expect((await nodes.toan1.getPayment(done.receipt.paymentHash)).status).toBe("Success");
  });

  it("pays with the built-in demo payer once, even when asked twice", async () => {
    const client = newClient();
    const reply = await client.send("/api/v1/text-stats", { text: "demo payer" });
    if (!("quote" in reply)) throw new Error("expected 402");
    const pay = async () =>
      (await fetch(`${baseUrl}/api/demo/pay`, {
        method: "POST",
        headers: { "content-type": "application/json", "X-Client-Key": client.clientKey },
        body: JSON.stringify({ requestId: reply.quote.requestId }),
      }).then((r) => r.json())) as { outcome: string; sends: number };
    expect(await pay()).toMatchObject({ outcome: "PAID", sends: 1 });
    expect(await pay()).toMatchObject({ outcome: "ALREADY_PAID", sends: 0 });
  });

  it("notices a payment without being asked by the client", async () => {
    const client = newClient();
    const reply = await client.send("/api/v1/text-stats", { text: "watcher" });
    if (!("quote" in reply)) throw new Error("expected 402");
    await client.pay(reply.quote);
    await gateway.payments.checkOpenRequests();
    expect(gateway.store.getRequest(reply.quote.requestId)!.status).toBe("PAID");
  });

  it("does not let a real payment unlock another request", async () => {
    const client = newClient();
    const paid = await client.call("/api/v1/text-stats", { text: "A" });
    const other = await client.send("/api/v1/text-stats", { text: "A" });
    if (!("quote" in other)) throw new Error("expected 402");
    await expect(
      client.send("/api/v1/text-stats", { text: "A" }, { "X-Request-Id": other.quote.requestId, "X-Payment-Hash": paid.receipt.paymentHash }),
    ).rejects.toMatchObject({ code: "PAYMENT_HASH_MISMATCH" });
  });

  it("expires a request when Toan3's node reports the invoice as expired", async () => {
    const { url } = await startGateway({ DATABASE_PATH: join(dir, "expiry.db"), INVOICE_EXPIRY_SECONDS: "2" });
    const client = newClient(url);
    const reply = await client.send("/api/v1/text-stats", { text: "late" });
    if (!("quote" in reply)) throw new Error("expected 402");
    await sleep(3_000);
    await expect(client.send("/api/v1/text-stats", { text: "late" }, { "X-Request-Id": reply.quote.requestId })).rejects.toMatchObject({ code: "INVOICE_EXPIRED" });
    await expect(client.pay(reply.quote)).rejects.toMatchObject({ code: "INVOICE_EXPIRED" });
  });

  it("does not pay when the price is above the client's limit", async () => {
    const client = newClient(baseUrl, "0.001");
    await expect(client.call("/api/v1/text-stats", { text: "expensive" })).rejects.toThrow(/above the limit/);
  });
});

describe("[REAL DEVNET] command-line consumer", () => {
  it("buys an API result without any interaction", async () => {
    const child = spawn(process.execPath, ["--import", "tsx", "src/cli/consumer.ts", "unit-converter", '{"value":1,"from":"km","to":"m"}'], {
      cwd: PROJECT_DIR,
      env: { ...process.env, GATEWAY_URL: baseUrl },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const code = await new Promise((resolve) => child.once("exit", resolve));
    expect(output).toContain('"result":1000');
    expect(output).toContain("Toan1 -> Toan2 -> Toan3");
    expect(code).toBe(0);
  });
});
