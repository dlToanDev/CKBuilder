import { existsSync } from "node:fs";
import { join } from "node:path";
import express, { type Express, type RequestHandler } from "express";
import { PROJECT_DIR } from "../config/config.js";
import { errorHandler, localHostOnly, requestLog, securityHeaders } from "../middleware/http.js";
import { paidApiRoutes } from "../routes/paid-api.js";
import { paymentRoutes } from "../routes/payments.js";
import { systemRoutes } from "../routes/system.js";
import type { Gateway } from "./context.js";
import { GatewayError } from "./errors.js";

/** `devFrontend` is Vite's middleware in development; otherwise the built files are served. */
export function createApp(gateway: Gateway, devFrontend?: RequestHandler): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(requestLog(gateway.logger));
  app.use(securityHeaders(Boolean(devFrontend)));
  app.use(localHostOnly(gateway.config.host));
  app.use("/api", express.json({ limit: "64kb" }));

  app.use(systemRoutes(gateway));
  app.use(paidApiRoutes(gateway));
  app.use(paymentRoutes(gateway));
  app.use("/api", () => {
    throw new GatewayError("NOT_FOUND", "No such endpoint");
  });

  if (devFrontend) {
    app.use(devFrontend);
  } else {
    const webDir = join(PROJECT_DIR, "dist", "web");
    app.use(express.static(webDir, { index: false }));
    app.get("/*path", (_req, res) => sendIndex(res));
    app.get("/", (_req, res) => sendIndex(res));
    const sendIndex = (res: express.Response) => {
      const index = join(webDir, "index.html");
      if (existsSync(index)) res.sendFile(index);
      else res.status(503).type("text").send("The web app is not built yet. Run: npm run build");
    };
  }
  app.use(errorHandler(gateway.logger));
  return app;
}
