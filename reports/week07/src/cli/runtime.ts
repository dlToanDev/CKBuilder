// Shared by the demo commands: configuration, nodes, and a running gateway.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, loadEnvFile, PROJECT_DIR } from "../config/config.js";
import { createNodes } from "../fiber/nodes.js";
import { sleep } from "../fiber/week06.js";

export { check, field, section, table, title } from "../../../week06/shared/print.js";

loadEnvFile();
export const config = loadConfig();
export const nodes = createNodes(config);
export const baseUrl = process.env.GATEWAY_URL?.replace(/\/$/, "") ?? `http://${config.host}:${config.port}`;

export async function getJson<T>(path: string): Promise<{ status: number; body: T }> {
  const res = await fetch(baseUrl + path, { signal: AbortSignal.timeout(20_000) });
  return { status: res.status, body: (await res.json()) as T };
}

async function gatewayState(): Promise<"ours" | "other" | "down"> {
  try {
    const { body } = await getJson<{ service?: string }>("/health");
    return body.service === "fiber-api-pay" ? "ours" : "other";
  } catch (error) {
    // fetch reports a refused connection as TypeError; anything else means a server answered.
    return error instanceof TypeError ? "down" : "other";
  }
}

export interface RunningGateway {
  startedHere: boolean;
  stop: () => Promise<void>;
  /** Keeps the command open while the gateway it started is running. */
  untilStopped: () => Promise<void>;
}

/** Uses the gateway that is already running, or starts one for the duration of the command. */
export async function ensureGateway(): Promise<RunningGateway> {
  const state = await gatewayState();
  if (state === "ours") return { startedHere: false, stop: async () => {}, untilStopped: async () => {} };
  if (state === "other") throw new Error(`Another program is using ${baseUrl}. Stop it or set PORT.`);
  if (process.env.GATEWAY_URL) throw new Error(`No gateway answers at ${baseUrl}`);

  const entry = join(PROJECT_DIR, "dist", "server", "server.js");
  if (!existsSync(entry)) throw new Error("The gateway is not built. Run: npm run build");
  const child = spawn(process.execPath, [entry], { stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, LOG_LEVEL: "warn" } });
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  let running = true;
  void exited.then(() => (running = false));
  process.once("exit", () => child.kill());
  for (let i = 0; i < 80; i++) {
    if (!running) throw new Error("The gateway stopped during startup (see the message above)");
    if ((await gatewayState()) === "ours") {
      return {
        startedHere: true,
        stop: async () => {
          child.kill();
          await exited;
        },
        untilStopped: () => exited,
      };
    }
    await sleep(250);
  }
  child.kill();
  throw new Error("The gateway did not become ready in 20 seconds");
}

export function run(name: string, main: () => Promise<boolean | void>) {
  main().then(
    (ok) => process.exit(ok === false ? 1 : 0),
    (error: Error) => {
      console.error(`\n${name} failed: ${error.message}`);
      process.exit(1);
    },
  );
}
