/**
 * Lesson 05 Step 05 - final verification of the dApp: static quality gates,
 * unit + Devnet integration tests, production build, CSP/secret scan of the
 * bundle, a headless browser smoke test against the PRODUCTION build, and
 * on-chain evidence. Read-only on chain (integration tests only dry-run).
 */
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

import { Report, fail } from "./lib/report";
import { identifyNetwork, rawRpc } from "../src/services/client";
import { ALLOWED_ACCOUNTS } from "../server/devwallet";
import { devKey } from "./node-signer";

const RPC = process.env.CKB_RPC_URL ?? "http://127.0.0.1:8114";
const LOG = "data/logs/05-final.json";
const report = new Report("05", "05", "DAPP FINAL VERIFICATION");

function run(cmd: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", env: { ...process.env, ...env, FORCE_COLOR: "0" }, timeout: 600_000 });
  return { ok: r.status === 0, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

function nodeTestCounts(out: string) {
  const n = (k: string) => Number(out.match(new RegExp(`^# ${k} (\\d+)`, "m"))?.[1] ?? NaN);
  return { tests: n("tests"), pass: n("pass"), fail: n("fail") };
}

async function up(url: string) {
  return fetch(url).then(r => r.ok).catch(() => false);
}

async function waitUp(url: string, seconds = 30) {
  for (let i = 0; i < seconds; i++) {
    if (await up(url)) return true;
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}

async function main() {
  report.section("ENVIRONMENT");
  const net = await identifyNetwork(RPC);
  report.kv("Chain / tip", `${net.chain} / ${net.tip} (epoch ${net.epoch})`);
  report.expect("Local Devnet", net.ok, net.reason ?? "ckb_dev");
  if (!net.ok) return report.finish(LOG);

  report.section("QUALITY GATES");
  const tsc = run("npx", ["tsc", "--noEmit"]);
  report.expect("Typecheck (tsc --noEmit)", tsc.ok, tsc.ok ? "0 errors" : tsc.out.split("\n")[0]);
  const lint = run("npx", ["eslint", ".", "--max-warnings", "0"]);
  report.expect("Lint (eslint, hooks + no dangerouslySetInnerHTML)", lint.ok, lint.ok ? "0 problems" : lint.out.trim().split("\n").at(-1));
  const unit = run("node", ["--import", "tsx", "--test", "tests/unit.test.ts"]);
  const u = nodeTestCounts(unit.out);
  report.expect("Unit tests", unit.ok, `${u.pass}/${u.tests} passed`);
  const integ = run("node", ["--import", "tsx", "--test", "tests/integration.test.ts"]);
  const i = nodeTestCounts(integ.out);
  report.expect("Devnet integration tests (dry-run only)", integ.ok, `${i.pass}/${i.tests} passed`);
  report.evidence.tests = { unit: u, integration: i };

  report.section("PRODUCTION BUILD");
  const build = run("npx", ["vite", "build"]);
  report.expect("vite build", build.ok, build.ok ? (build.out.match(/built in [\d.]+\s*m?s/)?.[0] ?? "ok") : build.out.slice(-160));
  const html = fs.existsSync("dist/index.html") ? fs.readFileSync("dist/index.html", "utf8") : "";
  report.expect("CSP meta in built index.html", /Content-Security-Policy/.test(html) && /script-src 'self'/.test(html) && !/unsafe-eval/.test(html));
  const bundle = fs.readdirSync("dist/assets").filter(f => f.endsWith(".js")).map(f => fs.readFileSync(path.join("dist/assets", f), "utf8")).join("\n");
  const keys = ALLOWED_ACCOUNTS.map(devKey).filter(Boolean).map(k => k!.slice(2).toLowerCase());
  report.expect("No dev-wallet private key in bundle", keys.length > 0 && keys.every(k => !bundle.toLowerCase().includes(k)), `${keys.length} keys checked (values not printed)`);
  report.kv("Bundle size", `${(bundle.length / 1024).toFixed(0)} KiB JS`);

  report.section("BROWSER SMOKE TEST (production build)");
  const children = [];
  if (!(await up("http://127.0.0.1:5174/devwallet/accounts"))) children.push(spawn("npx", ["tsx", "server/devwallet.ts"], { stdio: "ignore", detached: true }));
  const preview = spawn("npx", ["vite", "preview", "--strictPort"], { stdio: "ignore", detached: true });
  children.push(preview);
  try {
    const ready = (await waitUp("http://127.0.0.1:4173/")) && (await waitUp("http://127.0.0.1:4173/devwallet/accounts"));
    if (!ready) {
      report.check("Preview server + dev wallet started", "FAIL", "port 4173/5174 not reachable");
    } else {
      const res = await fetch("http://127.0.0.1:4173/");
      report.expect("Anti-framing headers (X-Frame-Options, frame-ancestors)", res.headers.get("x-frame-options") === "DENY" && /frame-ancestors 'none'/.test(res.headers.get("content-security-policy") ?? ""));
      const smoke = run("npx", ["tsx", "scripts/smoke.ts"], { APP_URL: "http://127.0.0.1:4173/" });
      const m = smoke.out.match(/SMOKE (PASS|FAIL): (\d+)\/(\d+)/);
      for (const line of smoke.out.split("\n").filter(l => /^(PASS|FAIL|SKIPPED) /.test(l))) report.note(line.replace(/\s+/g, " "));
      report.expect("Smoke test on production build", smoke.ok && !!m, m ? `${m[2]}/${m[3]} checks` : smoke.out.slice(-160));
    }
  } finally {
    // npx spawns grandchildren: signal the whole process group
    children.forEach(c => { try { process.kill(-c.pid!, "SIGTERM"); } catch { c.kill("SIGTERM"); } });
  }

  report.section("ON-CHAIN EVIDENCE");
  const status = async (h: string) => (await rawRpc<{ tx_status: { status: string } }>(RPC, "get_transaction", [h])).tx_status.status;
  const demo = JSON.parse(fs.readFileSync("data/demo-token-record.json", "utf8"));
  report.expect("DEMO xUDT mint committed", (await status(demo.txHash)) === "committed", demo.txHash);
  if (fs.existsSync("data/ui-transfer-record.json")) {
    const ui = JSON.parse(fs.readFileSync("data/ui-transfer-record.json", "utf8"));
    report.expect("dApp UI token transfer committed", (await status(ui.txHash)) === "committed", `${ui.amount} ${ui.token} #${ui.from} -> #${ui.to} ${ui.txHash}`);
  } else {
    report.check("dApp UI token transfer committed", "SKIPPED", "run npm run test:smoke -- --ui-transfer");
  }
  if (fs.existsSync("data/ui-mint-record.json")) {
    const m = JSON.parse(fs.readFileSync("data/ui-mint-record.json", "utf8"));
    const live = await rawRpc<{ status: string }>(RPC, "get_live_cell", [{ tx_hash: m.txHash, index: "0x0" }, false]).catch(() => ({ status: "error" }));
    report.expect("dApp UI Spore mint committed", (await status(m.txHash)) === "committed", `#${m.owner} ${m.sporeId}`);
    report.kv("UI-minted Spore cell", live.status);
  } else {
    report.check("dApp UI Spore mint committed", "SKIPPED", "run npm run test:smoke -- --ui-mint");
  }
  const genesis = JSON.parse(fs.readFileSync("../03_spore_protocol/data/spore-genesis-record.json", "utf8"));
  const spore = await rawRpc<{ status: string }>(RPC, "get_live_cell", [{ tx_hash: genesis.txHash, index: "0x" + Number(genesis.outputIndex).toString(16) }, false]).catch(() => ({ status: "error" }));
  report.expect("Lesson 03 Genesis Pass still live (not melted by the dApp)", spore.status === "live");
  report.kv("Lesson 01/02 tokens", "checked by integration test 9 (live supply = minted)");

  report.finish(LOG);
}

main().catch(error => fail(report, LOG, error));
