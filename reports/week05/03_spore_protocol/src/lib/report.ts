import fs from "node:fs";
import path from "node:path";

export type Status = "PASS" | "FAIL" | "PENDING" | "SKIPPED";

type CheckResult = { name: string; status: Status; detail?: string };

const LINE = "=".repeat(50);

/**
 * Screenshot-friendly terminal report.
 * Every status comes from an evaluated condition; nothing is printed as PASS
 * unless the caller passed a real boolean result.
 */
export class Report {
  readonly checks: CheckResult[] = [];
  readonly evidence: Record<string, unknown> = {};

  constructor(
    private readonly lesson: string,
    private readonly step: string,
    private readonly title: string
  ) {
    console.log(LINE);
    console.log("CKBUILDER - WEEK 05");
    console.log(`LESSON ${lesson} - STEP ${step}`);
    console.log(title);
    console.log(LINE);
  }

  section(name: string) {
    console.log(`\n[${name}]`);
  }

  kv(key: string, value: unknown) {
    console.log(`${(key + ":").padEnd(24)} ${String(value)}`);
  }

  note(text: string) {
    console.log(`  ${text}`);
  }

  check(name: string, status: Status, detail?: string) {
    this.checks.push({ name, status, detail });
    const suffix = detail ? `  (${detail})` : "";
    console.log(`${status.padEnd(8)} ${name}${suffix}`);
  }

  expect(name: string, condition: boolean, detail?: string) {
    this.check(name, condition ? "PASS" : "FAIL", detail);
    return condition;
  }

  /** Run a check that may throw; an exception is a FAIL, never a PASS. */
  async attempt(name: string, fn: () => Promise<string | void> | string | void) {
    try {
      const detail = await fn();
      this.check(name, "PASS", detail || undefined);
      return true;
    } catch (error) {
      this.check(name, "FAIL", shortError(error));
      return false;
    }
  }

  count(status: Status) {
    return this.checks.filter(c => c.status === status).length;
  }

  finalStatus(): Status {
    if (this.count("FAIL") > 0) return "FAIL";
    if (this.count("PENDING") > 0) return "PENDING";
    if (this.count("PASS") === 0) return "SKIPPED";
    return "PASS";
  }

  /** Print summary, persist detailed evidence, and set the process exit code. */
  finish(logFile: string) {
    const status = this.finalStatus();

    this.section("SUMMARY");
    console.log(`Passed:  ${this.count("PASS")}`);
    console.log(`Failed:  ${this.count("FAIL")}`);
    console.log(`Pending: ${this.count("PENDING")}`);
    console.log(`Skipped: ${this.count("SKIPPED")}`);
    console.log(`\nFINAL STATUS: ${status}`);
    console.log(`Evidence log: ${logFile}`);
    console.log(LINE);

    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.writeFileSync(
      logFile,
      JSON.stringify(
        {
          lesson: this.lesson,
          step: this.step,
          title: this.title,
          generatedAt: new Date().toISOString(),
          finalStatus: status,
          checks: this.checks,
          evidence: this.evidence,
        },
        (_, value) => (typeof value === "bigint" ? value.toString() : value),
        2
      ) + "\n"
    );

    if (status === "FAIL") {
      process.exitCode = 1;
    }
  }
}

export function shortError(error: unknown, max = 140): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, " ").slice(0, max);
}

export function fail(report: Report, logFile: string, error: unknown) {
  report.check("Unexpected error", "FAIL", shortError(error, 300));
  report.evidence.error = error instanceof Error ? error.stack : String(error);
  report.finish(logFile);
}
