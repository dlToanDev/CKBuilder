import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/** Finds reports/week07 from both src/ (tsx) and dist/server/ (built bundle). */
function findProjectDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, "package.json"))) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error("Cannot find the week07 project directory");
    dir = parent;
  }
  return dir;
}

export const PROJECT_DIR = findProjectDir();
export const APP_VERSION = "0.7.0";

const flag = (fallback: "true" | "false") =>
  z.enum(["true", "false"]).default(fallback).transform((value) => value === "true");
const count = (fallback: number, max = 1_000_000) => z.coerce.number().int().positive().max(max).default(fallback);
const rpcUrl = (port: number) => z.url({ protocol: /^https?$/ }).default(`http://127.0.0.1:${port}`);
const price = (fallback: string) => z.string().trim().default(fallback);

const EnvSchema = z.object({
  HOST: z.string().default("127.0.0.1"),
  PORT: count(3070, 65_535),
  APP_ENV: z.string().default("local-devnet"),
  DATABASE_PATH: z.string().default("./data/fiber-api-pay.db"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),
  FIBER_TOAN1_RPC: rpcUrl(8301),
  FIBER_TOAN2_RPC: rpcUrl(8302),
  FIBER_TOAN3_RPC: rpcUrl(8303),
  CKB_RPC: rpcUrl(8300),
  RPC_TIMEOUT_MS: count(8_000),
  INVOICE_EXPIRY_SECONDS: count(600, 86_400),
  PAYMENT_WAIT_MS: count(30_000),
  DEMO_PAYER_ENABLED: flag("true"),
  RATE_LIMIT_API: count(120),
  RATE_LIMIT_DEMO_PAY: count(60),
  PRICE_TEXT_ANALYTICS: price("0.01"),
  PRICE_JSON_FORMATTER: price("0.02"),
  PRICE_SHA256_HASH: price("0.03"),
  PRICE_UNIT_CONVERTER: price("0.05"),
});

export function isLoopback(host: string): boolean {
  const name = host.replace(/^\[|\]$/g, "").toLowerCase();
  return name === "localhost" || name === "::1" || /^127(\.\d{1,3}){3}$/.test(name);
}

export type AppConfig = ReturnType<typeof loadConfig>;

export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  const e = parsed.data;
  const rpc = { toan1: e.FIBER_TOAN1_RPC, toan2: e.FIBER_TOAN2_RPC, toan3: e.FIBER_TOAN3_RPC, ckb: e.CKB_RPC };

  // The demo payer spends Toan1's money, so it needs more than one switch to be on.
  const allLoopback = isLoopback(e.HOST) && Object.values(rpc).every((url) => isLoopback(new URL(url).hostname));
  const demoPayerBlockedBy = !e.DEMO_PAYER_ENABLED
    ? "DEMO_PAYER_ENABLED is false"
    : e.APP_ENV !== "local-devnet"
      ? `APP_ENV is "${e.APP_ENV}", not "local-devnet"`
      : !allLoopback
        ? "HOST or a node RPC address is not loopback"
        : null;

  return {
    appEnv: e.APP_ENV,
    host: e.HOST,
    port: e.PORT,
    databasePath: isAbsolute(e.DATABASE_PATH) ? e.DATABASE_PATH : resolve(PROJECT_DIR, e.DATABASE_PATH),
    logLevel: e.LOG_LEVEL,
    rpc,
    rpcTimeoutMs: e.RPC_TIMEOUT_MS,
    invoiceExpirySeconds: e.INVOICE_EXPIRY_SECONDS,
    paymentWaitMs: e.PAYMENT_WAIT_MS,
    demoPayerEnabled: demoPayerBlockedBy === null,
    demoPayerBlockedBy,
    rateLimit: { api: e.RATE_LIMIT_API, demoPay: e.RATE_LIMIT_DEMO_PAY },
    prices: {
      "text-analytics": e.PRICE_TEXT_ANALYTICS,
      "json-formatter": e.PRICE_JSON_FORMATTER,
      "sha256-hash": e.PRICE_SHA256_HASH,
      "unit-converter": e.PRICE_UNIT_CONVERTER,
    },
  };
}

/** Reads week07/.env if there is one. Values already in the environment win. */
export function loadEnvFile() {
  const file = join(PROJECT_DIR, ".env");
  if (existsSync(file)) process.loadEnvFile(file);
}
