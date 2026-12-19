// Loads week06/.env (if present) and exposes the three devnet Fiber nodes.
// Alice (node0) pays, Bob (node1) forwards, Charlie (node2) receives / acts as merchant.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FiberClient } from "./fiber.js";

export const WEEK06_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

const envFile = join(WEEK06_DIR, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

function env(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback;
}

export const config = {
  aliceRpc: env("FIBER_ALICE_RPC", "http://127.0.0.1:8301"),
  bobRpc: env("FIBER_BOB_RPC", "http://127.0.0.1:8302"),
  charlieRpc: env("FIBER_CHARLIE_RPC", "http://127.0.0.1:8303"),
  ckbRpc: env("CKB_RPC", "http://127.0.0.1:8300"),
  rpcTimeoutMs: Number(env("RPC_TIMEOUT_MS", "15000")),
  fiberForgeDir: env("FIBER_FORGE_DIR", "~/ckb-labs/fiber-forge").replace(/^~/, homedir()),
  fiberForgeNetworkName: env("FIBER_FORGE_NETWORK_NAME", "week06-clean"),
  checkoutPort: Number(env("CHECKOUT_PORT", "3060")),
  checkoutDevnetPayer: env("CHECKOUT_DEVNET_PAYER", "true") === "true",
};

export interface NamedNode {
  name: "Alice" | "Bob" | "Charlie";
  label: string;
  client: FiberClient;
}

export function devnetNodes() {
  const make = (name: NamedNode["name"], label: string, url: string): NamedNode => ({
    name,
    label,
    client: new FiberClient(url, config.rpcTimeoutMs),
  });
  return {
    alice: make("Alice", "node0", config.aliceRpc),
    bob: make("Bob", "node1", config.bobRpc),
    charlie: make("Charlie", "node2", config.charlieRpc),
  };
}

export function shortKey(pubkey: string): string {
  return `${pubkey.slice(0, 10)}…${pubkey.slice(-6)}`;
}
