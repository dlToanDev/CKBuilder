import { createServer } from "node:http";
import { join } from "node:path";
import type { RequestHandler } from "express";
import { loadConfig, loadEnvFile, PROJECT_DIR } from "./config/config.js";
import { createApp } from "./gateway/app.js";
import { createGateway } from "./gateway/context.js";

const OPEN_REQUEST_CHECK_MS = 1_000;

async function main() {
  loadEnvFile();
  const config = loadConfig();
  const gateway = createGateway(config);
  const { logger } = gateway;

  const http = createServer();
  let closeFrontend = async () => {};
  let devFrontend: RequestHandler | undefined;
  if (process.argv.includes("--dev")) {
    const { createServer: createVite } = await import("vite");
    const vite = await createVite({
      configFile: join(PROJECT_DIR, "frontend", "vite.config.ts"),
      server: { middlewareMode: true, ws: { server: http } },
      appType: "spa",
    });
    devFrontend = vite.middlewares;
    closeFrontend = () => vite.close();
  }
  http.on("request", createApp(gateway, devFrontend));

  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(config.port, config.host, resolve);
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      throw new Error(`Port ${config.port} is already in use. Stop the other program, or start with PORT=<free port>.`);
    }
    throw error;
  });
  logger.info("gateway started", {
    url: `http://${config.host}:${config.port}`,
    database: config.databasePath,
    demoPayer: config.demoPayerEnabled ? "enabled (Devnet only)" : `disabled: ${config.demoPayerBlockedBy}`,
  });

  const network = await gateway.networkStatus();
  if (network.status === "operational") logger.info("fiber network operational", { route: "Toan1 -> Toan2 -> Toan3" });
  else logger.warn("fiber network has problems", { status: network.status, problems: network.problems });

  logger.info("recovery finished", { ...(await gateway.payments.recover()) });

  // Notices payments made from an external wallet, and invoices that expire.
  let checking = false;
  const timer = setInterval(() => {
    if (checking) return;
    checking = true;
    void gateway.payments
      .checkOpenRequests()
      .catch((error: Error) => logger.error("open request check stopped", { error: error.message }))
      .finally(() => (checking = false));
  }, OPEN_REQUEST_CHECK_MS);

  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info("stopping", { signal });
    clearInterval(timer);
    const finish = () => {
      gateway.db.close();
      process.exit(0);
    };
    http.close(finish);
    http.closeIdleConnections();
    void closeFrontend();
    setTimeout(finish, 3_000).unref();
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
}

main().catch((error: Error) => {
  console.error(`Cannot start Fiber API Pay: ${error.message}`);
  process.exit(1);
});
