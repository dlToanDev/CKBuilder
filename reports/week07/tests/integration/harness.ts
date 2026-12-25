// FAKE Fiber node plus the real gateway. Nothing here touches a Fiber network, so a
// "payment" in these tests is only a status change in memory.

import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../src/config/config.js";
import type { NetworkStatus } from "../../src/fiber/network-status.js";
import type { MerchantNode } from "../../src/fiber/nodes.js";
import { RpcResponseError, RpcTimeoutError, type Invoice, type InvoiceStatus, type PayerNode } from "../../src/fiber/week06.js";
import { createApp } from "../../src/gateway/app.js";
import { createGateway, type Gateway } from "../../src/gateway/context.js";
import { createLogger } from "../../src/services/logger.js";

interface FakeInvoice {
  address: string;
  invoice: Invoice;
  status: InvoiceStatus;
  payment: "Success" | "Failed" | "Inflight" | null;
}

export class FakeFiber implements MerchantNode, PayerNode {
  readonly invoices = new Map<string, FakeInvoice>();
  invoicesCreated = 0;
  sends = 0;
  /** What send_payment does next. */
  sendMode: "pay" | "no-route" | "lost-reply" | "hang" = "pay";
  merchantDown = false;
  /** Delay of the fee and duration lookup on the payer node. */
  detailsDelayMs = 0;

  newInvoice: MerchantNode["newInvoice"] = async ({ amount, description, expirySeconds }) => {
    if (this.merchantDown) throw new RpcTimeoutError("fake://toan3", "new_invoice", 1);
    this.invoicesCreated++;
    const hash = `0x${randomBytes(32).toString("hex")}`;
    const address = `fibd${amount}1${hash.slice(2)}`;
    const invoice: Invoice = {
      currency: "Fibd",
      amount: `0x${amount.toString(16)}`,
      data: {
        timestamp: `0x${Date.now().toString(16)}`,
        payment_hash: hash,
        attrs: [{ description }, { expiry_time: `0x${(expirySeconds ?? 600n).toString(16)}` }],
      },
    };
    this.invoices.set(hash, { address, invoice, status: "Open", payment: null });
    return { invoice_address: address, invoice };
  };

  getInvoice: MerchantNode["getInvoice"] = async (hash) => {
    if (this.merchantDown) throw new RpcTimeoutError("fake://toan3", "get_invoice", 1);
    const found = this.byHash(hash);
    return { invoice_address: found.address, invoice: found.invoice, status: found.status };
  };

  parseInvoice: PayerNode["parseInvoice"] = async (address) => this.byAddress(address).invoice;

  sendPayment: PayerNode["sendPayment"] = async ({ invoice }) => {
    this.sends++;
    const target = this.byAddress(invoice!);
    const hash = target.invoice.data.payment_hash;
    if (this.sendMode === "no-route") throw new RpcResponseError("send_payment", -32000, "PathFind error: no path found");
    if (this.sendMode === "hang") {
      target.payment = "Inflight";
    } else {
      target.payment = "Success";
      target.status = "Paid";
    }
    if (this.sendMode === "lost-reply") throw new RpcTimeoutError("fake://toan1", "send_payment", 1);
    return this.payment(hash, "Created");
  };

  getPayment: PayerNode["getPayment"] = async (hash) => {
    const found = this.byHash(hash);
    if (!found.payment) throw new RpcResponseError("get_payment", -32000, "Payment session not found");
    return this.payment(hash, found.payment);
  };

  /** A payment from some other wallet, seen only by the merchant. */
  payDirectly(hash: string) {
    this.byHash(hash).status = "Paid";
  }

  private payment(hash: string, status: "Created" | "Success" | "Failed" | "Inflight") {
    return { payment_hash: hash, status, created_at: `0x${Date.now().toString(16)}`, last_updated_at: "0x0", failed_error: null, fee: "0x3e8" };
  }
  private byHash(hash: string): FakeInvoice {
    const found = this.invoices.get(hash);
    if (!found) throw new RpcResponseError("get_invoice", -32000, "invoice not found");
    return found;
  }
  private byAddress(address: string): FakeInvoice {
    return [...this.invoices.values()].find((i) => i.address === address)!;
  }
}

const NETWORK: NetworkStatus = {
  status: "operational",
  problems: [],
  checkedAt: new Date(0).toISOString(),
  ckb: { online: true, tipBlock: 1, error: null },
  nodes: (["Toan1", "Toan2", "Toan3"] as const).map((name) => ({
    name, role: "fake", online: true, version: "fake", pubkey: name, peers: 1, latencyMs: 1, error: null,
  })),
  channels: [],
  directToan1Toan3Channel: false,
};

export const CLIENT = "test-client-key-alpha";
export const OTHER_CLIENT = "test-client-key-bravo";
export const TEXT = { text: "hello fiber world" };

export interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test bodies are checked by the assertions
  body: any;
  headers: Headers;
}

export class Harness {
  readonly fiber = new FakeFiber();
  readonly dir = mkdtempSync(join(tmpdir(), "week07-test-"));
  gateway!: Gateway;
  private server!: Server;
  private base = "";

  static async start(env: Record<string, string> = {}): Promise<Harness> {
    const harness = new Harness();
    await harness.boot(env);
    return harness;
  }

  private async boot(env: Record<string, string>) {
    const config = loadConfig({ DATABASE_PATH: join(this.dir, "test.db"), LOG_LEVEL: "silent", PAYMENT_WAIT_MS: "300", ...env });
    const fee = async (hash: string) => {
      await new Promise((resolve) => setTimeout(resolve, this.fiber.detailsDelayMs));
      return {
        submittedAt: Date.now() - 20 - this.fiber.detailsDelayMs,
        fee: 1000n,
        route: this.fiber.invoices.get(hash)?.payment ? { hops: ["Toan1", "Toan2", "Toan3"], basis: "fake" } : null,
      };
    };
    this.gateway = createGateway(config, {
      merchant: this.fiber,
      payer: this.fiber,
      observePayer: fee,
      networkStatus: async () => NETWORK,
      logger: createLogger("silent"),
    });
    this.server = createServer(createApp(this.gateway));
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  /** Closes everything and opens the same database file again, like a process restart. */
  async restart(env: Record<string, string> = {}) {
    await this.close();
    await this.boot(env);
    return this.gateway.payments.recover();
  }

  async close() {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
    this.gateway.db.close();
  }

  async stop() {
    await this.close();
    rmSync(this.dir, { recursive: true, force: true });
  }

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
    const res = await fetch(this.base + path, {
      method,
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text.startsWith("{") ? JSON.parse(text) : text };
  }

  textStats(headers: Record<string, string> = {}, body: unknown = TEXT, client = CLIENT) {
    return this.call("POST", "/api/v1/text-stats", body, { "X-Client-Key": client, ...headers });
  }

  pay(requestId: string, client = CLIENT) {
    return this.call("POST", "/api/demo/pay", { requestId }, { "X-Client-Key": client });
  }

  count(sql: string): number {
    return (this.gateway.db.prepare(sql).get() as { n: number }).n;
  }
}
