// Lesson 03: runs the real security test files and prints their results, then repeats the
// most important attacks against the running gateway with real Devnet payments.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROJECT_DIR } from "../config/config.js";
import { ckbToShannons } from "../fiber/week06.js";
import { ApiError, FiberApiPayClient } from "./client.js";
import { baseUrl, check, ensureGateway, field, nodes, run, section, title } from "./runtime.js";

interface Report {
  numTotalTests: number;
  numPassedTests: number;
  numFailedTests: number;
  testResults: { assertionResults: { ancestorTitles: string[]; title: string; status: string }[] }[];
}

/** Runs vitest in a child process and reads its own JSON report, so no result is retyped here. */
async function runTests(): Promise<Report> {
  const dir = mkdtempSync(join(tmpdir(), "week07-report-"));
  const file = join(dir, "report.json");
  const args = ["vitest", "run", "--project", "integration", "tests/integration/security-reliability.test.ts", "--reporter=json", `--outputFile=${file}`];
  await new Promise<void>((resolve, reject) => {
    spawn("npx", args, { cwd: PROJECT_DIR, stdio: "ignore" }).once("error", reject).once("exit", () => resolve());
  });
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Report;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const errorOf = (promise: Promise<unknown>) => promise.then(() => "accepted", (e: unknown) => (e instanceof ApiError ? `${e.status} ${e.code}` : String(e)));

run("Demo 04", async () => {
  title("Lesson 03 - Security and payment reliability");
  const [gateway, report] = await Promise.all([ensureGateway(), runTests()]);

  let group = "";
  for (const test of report.testResults.flatMap((file) => file.assertionResults)) {
    const name = test.ancestorTitles.join(" ");
    if (name !== group) section((group = name));
    check(test.status === "passed", test.title);
  }

  section("[REAL DEVNET] the same attacks on the running gateway");
  const options = { baseUrl, payer: nodes.toan1, maxShannons: ckbToShannons("0.1") };
  const client = new FiberApiPayClient(options);
  const path = "/api/v1/text-stats";
  const body = { text: "request A" };
  const paid = await client.call(path, body);
  const unpaid = await client.send(path, body);
  if (!("quote" in unpaid)) throw new Error("Expected HTTP 402 for request B");
  const hashA = { "X-Payment-Hash": paid.receipt.paymentHash };
  const idA = { "X-Request-Id": paid.requestId };
  const [replay, payload, stranger, retries] = await Promise.all([
    errorOf(client.send(path, body, { "X-Request-Id": unpaid.quote.requestId, ...hashA })),
    errorOf(client.send(path, { text: "request B" }, idA)),
    errorOf(new FiberApiPayClient(options).send(path, body, idA)),
    Promise.all(Array.from({ length: 10 }, () => client.send(path, body, idA))),
  ]);
  const detail = (await (await fetch(`${baseUrl}/api/transactions/${paid.requestId}`)).json()) as { execution: { attempts: number } };
  const live = [
    check(replay === "409 PAYMENT_HASH_MISMATCH", `payment of request A used for request B: ${replay}`),
    check(payload === "409 PAYLOAD_MISMATCH", `paid request ID with another body: ${payload}`),
    check(stranger === "403 NOT_REQUEST_OWNER", `paid request ID from another client: ${stranger}`),
    check(retries.every((r) => "paid" in r && r.paid.replayed) && detail.execution.attempts === 1, `10 simultaneous retries: stored result, ${detail.execution.attempts} execution`),
  ];

  section("Summary");
  field("automated tests", `${report.numPassedTests} passed, ${report.numFailedTests} failed, ${report.numTotalTests} total (fake node)`);
  field("live checks", `${live.filter(Boolean).length} of ${live.length} passed (real Devnet payment)`);
  await gateway.stop();
  return report.numTotalTests > 0 && report.numPassedTests === report.numTotalTests && live.every(Boolean);
});
