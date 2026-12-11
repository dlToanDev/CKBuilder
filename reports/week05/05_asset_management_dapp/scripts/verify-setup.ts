/**
 * Lesson 05 Step 01 - environment and configuration checks for the dApp.
 * Read-only: nothing is signed or broadcast. Key files are checked for
 * existence and permissions only; their contents are never printed.
 */
import fs from "node:fs";
import { ccc } from "@ckb-ccc/core";

import { Report, fail } from "./lib/report";
import { createDevnetClient, identifyNetwork, rawRpc, SCRIPTS } from "../src/services/client";
import { ALLOWED_ACCOUNTS } from "../server/devwallet";
import { devKey, devKeyPath } from "./node-signer";

const RPC = process.env.CKB_RPC_URL ?? "http://127.0.0.1:8114";
const LOG = "data/logs/01-setup.json";
const report = new Report("05", "01", "ASSET MANAGEMENT DAPP SETUP");

function installedVersion(name: string): string | undefined {
  const file = `node_modules/${name}/package.json`;
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).version : undefined;
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));

  report.section("ENVIRONMENT");
  report.kv("Node.js", process.version);
  report.kv("Working directory", process.cwd().split("/").slice(-3).join("/"));
  const pinned = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>;
  const mismatched = Object.entries(pinned).filter(([n, v]) => installedVersion(n) !== v);
  for (const n of ["@ckb-ccc/core", "@ckb-ccc/spore", "react", "vite", "typescript"]) report.kv(n, installedVersion(n) ?? "missing");
  report.expect("Node.js >= 20", Number(process.versions.node.split(".")[0]) >= 20, process.version);
  report.expect("All dependencies installed at pinned versions", mismatched.length === 0, mismatched.length ? mismatched.map(([n]) => n).join(", ") : `${Object.keys(pinned).length} exact pins`);

  const net = await identifyNetwork(RPC);
  report.kv("RPC", RPC);
  report.kv("Chain / tip", `${net.chain} / ${net.tip} (epoch ${net.epoch})`);
  report.kv("Genesis", net.genesisHash);
  report.expect("Local Devnet (ckb_dev, not Mainnet/Testnet)", net.ok, net.reason ?? "ckb_dev");
  if (!net.ok) return report.finish(LOG);
  const client = await createDevnetClient(RPC);

  report.section("CONFIGURATION");
  for (const [name, info] of Object.entries({ sUDT: SCRIPTS.sudt(), xUDT: SCRIPTS.xudt(), Spore: SCRIPTS.spore(), Cluster: SCRIPTS.cluster() })) {
    const dep = ccc.OutPoint.from(info.cellDeps[0].cellDep.outPoint);
    const live = await rawRpc<{ status: string }>(RPC, "get_live_cell", [{ tx_hash: dep.txHash, index: "0x" + dep.index.toString(16) }, false]);
    report.expect(`${name} contract cell dep live`, live.status === "live", `${dep.txHash.slice(0, 12)}...:${dep.index}`);
  }
  const dao = await client.getKnownScript(ccc.KnownScript.NervosDao);
  report.kv("Nervos DAO type hash", dao.codeHash);

  const keys = ALLOWED_ACCOUNTS.map(a => ({ a, ok: !!devKey(a), mode: fs.existsSync(devKeyPath(a)) ? (fs.statSync(devKeyPath(a)).mode & 0o777).toString(8) : "-" }));
  report.kv("Dev-wallet accounts", keys.map(k => `#${k.a}:${k.ok ? k.mode : "missing"}`).join(" "));
  report.expect("Dev-wallet key files present (outside repo)", keys.every(k => k.ok));
  report.expect("Key files not group/world readable", keys.every(k => k.mode === "600"));

  const vite = fs.readFileSync("vite.config.ts", "utf8");
  report.expect("Dev server bound to 127.0.0.1 (strictPort)", /host:\s*"127\.0\.0\.1"/.test(vite) && /strictPort:\s*true/.test(vite));
  report.expect("Production CSP configured", /Content-Security-Policy/.test(vite) && /script-src 'self'/.test(vite));

  report.section("VALIDATION");
  const demo = fs.existsSync("data/demo-token-record.json") ? JSON.parse(fs.readFileSync("data/demo-token-record.json", "utf8")) : undefined;
  if (!demo) {
    report.check("DEMO xUDT token minted", "PENDING", "run npm run setup:demo-token");
  } else {
    const type = ccc.Script.from({ codeHash: SCRIPTS.xudt().codeHash, hashType: SCRIPTS.xudt().hashType, args: demo.args });
    const tx = await rawRpc<{ tx_status: { status: string } }>(RPC, "get_transaction", [demo.txHash]);
    report.kv("DEMO type hash", demo.typeHash);
    report.expect("DEMO mint committed", tx.tx_status.status === "committed", demo.txHash.slice(0, 18) + "...");
    report.expect("DEMO type hash matches xUDT(owner #8)", type.hash() === demo.typeHash);
  }
  const wallet = await fetch("http://127.0.0.1:5174/devwallet/accounts").then(r => r.ok).catch(() => false);
  if (wallet) report.check("Dev wallet service reachable", "PASS", "127.0.0.1:5174");
  else report.check("Dev wallet service reachable", "SKIPPED", "not running; start with npm run dev");

  report.note("Start the app: npm run dev  ->  http://127.0.0.1:5173/");
  report.finish(LOG);
}

main().catch(error => fail(report, LOG, error));
