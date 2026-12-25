import type { ErrorRequestHandler, RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { isLoopback } from "../config/config.js";
import { classifyError, GatewayError } from "../gateway/errors.js";
import type { Logger } from "../services/logger.js";

export function requestLog(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const started = performance.now();
    res.on("finish", () => {
      const path = req.originalUrl.split("?")[0];
      if (!/^\/(api|health)/.test(path)) return;
      const fields = { method: req.method, path, status: res.statusCode, ms: Math.round(performance.now() - started) };
      // Dashboard polling is noise at info level.
      if (req.method === "GET" && res.statusCode < 400) logger.debug("http", fields);
      else logger.info("http", fields);
    });
    next();
  };
}

export function securityHeaders(dev: boolean): RequestHandler {
  return (_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    // Vite's dev client needs inline scripts and a websocket, so the policy is for the built app.
    if (!dev) {
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
    }
    next();
  };
}

const hostName = (host: string) => host.replace(/:\d+$/, "");

/**
 * A loopback server still answers a web page whose domain was re-pointed at 127.0.0.1 (DNS
 * rebinding). Such a request carries the foreign name in Host, so other names are refused.
 */
export function localHostOnly(bindHost: string): RequestHandler {
  return (req, _res, next) => {
    if (isLoopback(bindHost) && !isLoopback(hostName(req.headers.host ?? ""))) {
      throw new GatewayError("FORBIDDEN_ORIGIN", "This gateway only answers to localhost");
    }
    next();
  };
}

/** Other websites must not be able to spend Toan1's funds through the visitor's browser. */
export const sameOriginOnly: RequestHandler = (req, _res, next) => {
  const { origin, host } = req.headers;
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== host)) throw new GatewayError("FORBIDDEN_ORIGIN", "Cross-origin payments are not allowed");
  next();
};

export function limitPerMinute(limit: number): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new GatewayError("RATE_LIMITED", `Limit of ${limit} requests per minute reached`)),
  });
}

export const requireJson: RequestHandler = (req, _res, next) => {
  if (!req.is("application/json")) throw new GatewayError("UNSUPPORTED_MEDIA_TYPE", "Send the request as application/json");
  next();
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error, req, res, next) => {
    if (res.headersSent) return next(error);
    const bodyError = (error as { type?: string }).type;
    const known =
      bodyError === "entity.too.large" ? new GatewayError("PAYLOAD_TOO_LARGE", "The request body is larger than 64 KB")
      : bodyError === "entity.parse.failed" ? new GatewayError("INVALID_JSON", "The request body is not valid JSON")
      : classifyError(error);
    if (known.code === "INTERNAL_ERROR") {
      logger.error("unhandled error", { path: req.path, error: (error as Error).stack ?? String(error) });
    }
    res.status(known.status).json({ error: known.code, message: known.message, ...known.details });
  };
}
