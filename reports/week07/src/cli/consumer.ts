// Machine-to-machine API consumer. Calls a paid API and pays for it without a person or a
// browser, the way an automated service or an AI agent could.
//
//   npm run consumer                         runs all four APIs with sample input
//   npm run consumer -- text-analytics '{"text":"hello"}'
//   npm run consumer -- --max 0.02 ...       refuses anything more expensive than 0.02 CKB
//
// GATEWAY_URL selects another gateway. The payer is Toan1's node (Devnet only).

import { parseArgs } from "node:util";
import { ckbToShannons } from "../fiber/week06.js";
import { FiberApiPayClient } from "./client.js";
import { baseUrl, check, config, ensureGateway, field, getJson, nodes, run, section, title } from "./runtime.js";

interface CatalogEntry {
  id: string;
  name: string;
  path: string;
  priceCkb: string;
  sample: unknown;
}

run("Consumer", async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { max: { type: "string", default: "0.1" }, "keep-open": { type: "boolean", default: false } },
  });
  if (!config.demoPayerEnabled) throw new Error(`Paying with Toan1 is Devnet only and is off: ${config.demoPayerBlockedBy}`);
  title("Fiber API Pay - automated API consumer (payer: Toan1, Devnet only)");
  const gateway = await ensureGateway();

  const { body: catalog } = await getJson<{ apis: CatalogEntry[] }>("/api/catalog");
  const [wanted, input] = positionals;
  const selected = wanted ? catalog.apis.filter((api) => api.id === wanted) : catalog.apis;
  if (!selected.length) throw new Error(`Unknown API "${wanted}". Available: ${catalog.apis.map((a) => a.id).join(", ")}`);

  const client = new FiberApiPayClient({
    baseUrl,
    payer: nodes.toan1,
    maxShannons: ckbToShannons(values.max),
    onStep: (step, detail) => console.log(`  ${step.padEnd(8)} ${detail}`),
  });
  let completed = 0;
  for (const api of selected) {
    section(`${api.name} (${api.priceCkb} CKB)`);
    const done = await client.call(api.path, input ? JSON.parse(input) : api.sample);
    console.log(`  ${JSON.stringify(done.result)}`);
    const { receipt } = done;
    field("receipt", `${receipt.amountCkb} CKB + ${receipt.feeCkb ?? "?"} fee, ${receipt.durationMs ?? "?"} ms, ${receipt.route?.join(" -> ") ?? "route unknown"}`);
    if (done.status === "COMPLETED") completed++;
  }
  console.log();
  const ok = check(completed === selected.length, `${completed} of ${selected.length} API calls paid and completed without a person`);
  if (values["keep-open"]) {
    console.log(`\n  Open ${baseUrl}/playground`);
    if (gateway.startedHere) {
      console.log("  The gateway keeps running for the browser. Press Ctrl+C to stop it.");
      await gateway.untilStopped();
    }
  }
  await gateway.stop();
  return ok;
});
