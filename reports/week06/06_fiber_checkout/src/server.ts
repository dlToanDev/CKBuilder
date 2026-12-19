// Lesson 06: Fiber Checkout Playground backend.
//
// The browser only talks to this server. Fiber RPC endpoints stay on the server side,
// and an order becomes PAID only after the merchant node (Charlie) reports its invoice
// as Paid. The optional "Devnet test payment" route lets the backend pay from Alice's
// node so the flow can be tried without a wallet; it is disabled by CHECKOUT_DEVNET_PAYER=false.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { shannonsToCkb } from "../../shared/amounts.js";
import { config, devnetNodes, WEEK06_DIR } from "../../shared/config.js";
import { RpcConnectionError, RpcTimeoutError } from "../../shared/rpc.js";
import { ReliablePayer } from "../../04_payment_reliability/src/reliable-payer.js";
import { OrderStore, type Order } from "../../05_order_payment/src/order-store.js";
import { OrderError, OrderService, PRODUCTS } from "../../05_order_payment/src/order-service.js";

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const HOST = "127.0.0.1";

const { alice, charlie } = devnetNodes();
const orders = new OrderService(new OrderStore(join(WEEK06_DIR, "data", "orders-checkout.json")), charlie.client);
const devnetPayer = new ReliablePayer(alice.client);

/** The order fields the browser is allowed to see. */
function orderView(order: Order) {
  return {
    id: order.id,
    productName: order.productName,
    amountCkb: shannonsToCkb(BigInt(order.amount)),
    status: order.status,
    paymentHash: order.paymentHash ?? null,
    invoice: order.invoice ?? null,
    invoiceExpiresAt: order.invoiceExpiresAt ?? null,
    paidAt: order.paidAt ?? null,
    network: "Devnet",
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) throw new OrderError("BAD_STATE", "Request body too large");
  }
  return body ? JSON.parse(body) : {};
}

const STATIC_FILES: Record<string, string> = {
  "/": "index.html",
  "/app.js": "app.js",
  "/style.css": "style.css",
};
const MIME: Record<string, string> = { html: "text/html", js: "text/javascript", css: "text/css" };

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", `http://${HOST}`);
  const path = url.pathname;

  if (req.method === "GET" && STATIC_FILES[path]) {
    const file = STATIC_FILES[path];
    res.writeHead(200, { "content-type": `${MIME[file.split(".").pop()!]}; charset=utf-8` });
    res.end(await readFile(join(PUBLIC_DIR, file)));
    return;
  }

  if (req.method === "GET" && path === "/api/product") {
    const p = PRODUCTS[0];
    sendJson(res, 200, { id: p.id, name: p.name, priceCkb: shannonsToCkb(p.price), network: "Devnet", devnetPayer: config.checkoutDevnetPayer });
    return;
  }

  if (req.method === "POST" && path === "/api/orders") {
    const { productId } = await readJson(req);
    const created = orders.createOrder(String(productId ?? ""));
    const withInvoice = await orders.requestPayment(created.id);
    sendJson(res, 201, orderView(withInvoice));
    return;
  }

  const match = /^\/api\/orders\/(ord_[0-9a-f]{8})(\/[a-z-]+(?:\.svg)?)?$/.exec(path);
  if (!match) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }
  const [, orderId, action = ""] = match;

  if (req.method === "GET" && action === "") {
    sendJson(res, 200, orderView(orders.getOrder(orderId)));
  } else if (req.method === "GET" && action === "/qr.svg") {
    const order = orders.getOrder(orderId);
    if (!order.invoice) throw new OrderError("BAD_STATE", "Order has no invoice yet");
    // The QR code contains exactly the encoded Fiber invoice, nothing else.
    const svg = await QRCode.toString(order.invoice, { type: "svg", margin: 2, errorCorrectionLevel: "L" });
    res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "no-store" });
    res.end(svg);
  } else if (req.method === "POST" && action === "/invoice") {
    sendJson(res, 200, orderView(await orders.requestPayment(orderId)));
  } else if (req.method === "POST" && action === "/verify") {
    const result = await orders.verifyPayment(orderId);
    sendJson(res, 200, { ...orderView(result.order), invoiceStatus: result.invoiceStatus, changed: result.changed });
  } else if (req.method === "POST" && action === "/devnet-pay") {
    if (!config.checkoutDevnetPayer) {
      sendJson(res, 403, { error: "Devnet test payer is disabled (CHECKOUT_DEVNET_PAYER=false)" });
      return;
    }
    const order = orders.getOrder(orderId);
    if (order.status !== "AWAITING_PAYMENT" || !order.invoice) {
      throw new OrderError("BAD_STATE", `Order is ${order.status}, nothing to pay`);
    }
    // Paying does not change the order. The browser calls /verify afterwards and only
    // the merchant node's answer can mark the order PAID.
    const report = await devnetPayer.payInvoice(order.invoice);
    const r = report.result;
    sendJson(res, 200, { outcome: r.outcome, detail: r.outcome === "FAILED" ? r.reason : undefined, sends: report.sends });
  } else {
    sendJson(res, 404, { error: "Not found" });
  }
}

const server = createServer((req, res) => {
  handle(req, res).catch((error) => {
    if (error instanceof OrderError) {
      sendJson(res, error.code === "NOT_FOUND" ? 404 : 400, { error: error.message });
    } else if (error instanceof RpcConnectionError || error instanceof RpcTimeoutError) {
      sendJson(res, 502, { error: `Fiber node unavailable: ${error.message}` });
    } else if (error instanceof SyntaxError) {
      sendJson(res, 400, { error: "Invalid JSON body" });
    } else {
      console.error(error);
      sendJson(res, 500, { error: error.message });
    }
  });
});

server.listen(config.checkoutPort, HOST, () => {
  console.log(`Fiber Checkout Playground: http://${HOST}:${config.checkoutPort}`);
  console.log(`Merchant node (Charlie): ${charlie.client.url}`);
  console.log(`Devnet test payer (Alice): ${config.checkoutDevnetPayer ? alice.client.url : "disabled"}`);
});
