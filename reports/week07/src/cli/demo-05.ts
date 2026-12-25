// Lesson 04: fills the dashboard with real traffic. Every row comes from an HTTP request to
// the gateway, and every paid row from a real Devnet payment. Nothing is written to the
// database directly.

import { ckbToShannons } from "../fiber/week06.js";
import { FiberApiPayClient } from "./client.js";
import { baseUrl, check, ensureGateway, field, getJson, nodes, run, section, title } from "./runtime.js";

const TRAFFIC: [string, unknown][] = [
  ["/api/v1/text-stats", { text: "Pay per request.\nBuild without subscriptions." }],
  ["/api/v1/json-format", { json: '{"node":"toan1","role":"consumer"}' }],
  ["/api/v1/text-stats", { text: "Toan1 pays, Toan2 routes, Toan3 delivers." }],
  ["/api/v1/hash", { data: "Fiber API Pay" }],
  ["/api/v1/convert", { value: 42.195, from: "km", to: "mi" }],
  ["/api/v1/text-stats", { text: "Micropayments settle in milliseconds." }],
  ["/api/v1/hash", { data: "Nervos CKB" }],
  ["/api/v1/json-format", { json: "[1,2,3]", indent: 4 }],
];

run("Demo 05", async () => {
  title("Lesson 04 - Developer dashboard with real Devnet traffic");
  const gateway = await ensureGateway();
  const client = new FiberApiPayClient({ baseUrl, payer: nodes.toan1, maxShannons: ckbToShannons("0.1") });

  section(`Sending ${TRAFFIC.length} paid requests and 1 unpaid request`);
  let paid = 0;
  for (const [path, body] of TRAFFIC) {
    const done = await client.call(path, body);
    if (check(done.status === "COMPLETED", `${path.padEnd(20)} ${done.receipt.amountCkb.padEnd(5)} CKB  ${String(done.receipt.durationMs ?? "-").padStart(4)} ms  ${done.receipt.paymentHash.slice(0, 18)}…`)) paid++;
  }
  await client.send("/api/v1/convert", { value: 1, from: "GiB", to: "MB" });
  console.log("  [ -- ] one request left unpaid on purpose: it shows as awaiting payment, later as expired");

  section("Dashboard totals (GET /api/dashboard/stats)");
  const { body: stats } = await getJson<Record<string, string | number | null>>("/api/dashboard/stats");
  field("total / paid requests", `${stats.totalRequests} / ${stats.paidRequests}`);
  field("revenue", `${stats.revenueCkb} CKB`);
  field("routing fees", `${stats.routingFeesCkb ?? "-"} CKB`);
  field("average settlement", `${stats.averageSettlementMs ?? "-"} ms`);

  console.log(`\n  Open ${baseUrl}/`);
  if (gateway.startedHere && !process.argv.includes("--no-wait")) {
    console.log("  The gateway keeps running for the browser. Press Ctrl+C to stop it.");
    await gateway.untilStopped();
  } else {
    await gateway.stop();
  }
  return paid === TRAFFIC.length;
});
