import { Router } from "express";
import { z } from "zod";
import { APP_VERSION } from "../config/config.js";
import { GatewayError } from "../gateway/errors.js";
import type { Gateway } from "../gateway/context.js";
import { eventView, paymentView } from "../payments/views.js";
import { ACTIVITY_RANGES, listTransactions, readActivity, readStats } from "../services/dashboard.js";
import { API_IDS, REQUEST_STATUSES } from "../types/domain.js";

const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === "" ? undefined : v), schema.optional());
const TransactionQuery = z.object({
  status: optional(z.enum(REQUEST_STATUSES)),
  api: optional(z.enum(API_IDS)),
  search: optional(z.string().trim().max(80)),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
const ActivityQuery = z.object({ range: z.enum(ACTIVITY_RANGES).default("24h") });

function parseQuery<T extends z.ZodType>(schema: T, query: unknown): z.infer<T> {
  const parsed = schema.safeParse(query);
  if (!parsed.success) throw new GatewayError("INVALID_INPUT", z.prettifyError(parsed.error));
  return parsed.data;
}

function databaseHealth(gateway: Gateway) {
  try {
    const ok = gateway.db.pragma("quick_check(1)", { simple: true }) === "ok";
    return { ok, engine: "SQLite", journalMode: String(gateway.db.pragma("journal_mode", { simple: true })) };
  } catch {
    return { ok: false, engine: "SQLite", journalMode: null };
  }
}

/** Health, catalog and the read-only operator views used by the dashboard. */
export function systemRoutes(gateway: Gateway): Router {
  const router = Router();
  const { config, db } = gateway;

  router.get("/health", async (_req, res) => {
    const network = await gateway.networkStatus();
    const database = databaseHealth(gateway);
    const merchantOnline = network.nodes.some((n) => n.name === "Toan3" && n.online);
    // Without the database or the merchant node no payment can be taken or checked.
    const healthy = database.ok && merchantOnline;
    res.status(healthy ? 200 : 503).json({
      status: !healthy ? "unhealthy" : network.status === "operational" ? "ok" : "degraded",
      service: "fiber-api-pay",
      version: APP_VERSION,
      uptimeSeconds: Math.round((Date.now() - gateway.startedAt) / 1000),
      checks: { database: database.ok, merchantNode: merchantOnline, network: network.status, ckbNode: network.ckb.online },
    });
  });

  router.get("/api/catalog", (_req, res) => void res.json({ currency: "CKB", network: "Fiber local Devnet", apis: gateway.catalog.publicView() }));

  // 503 when no node answers, so a script cannot mistake a dead network for a healthy one.
  router.get("/api/network/status", async (_req, res) => {
    const status = await gateway.networkStatus();
    res.status(status.status === "unavailable" ? 503 : 200).json(status);
  });

  router.get("/api/dashboard/stats", (_req, res) => void res.json(readStats(db)));
  router.get("/api/dashboard/activity", (req, res) => void res.json(readActivity(db, parseQuery(ActivityQuery, req.query).range)));

  router.get("/api/transactions", (req, res) => void res.json(listTransactions(db, parseQuery(TransactionQuery, req.query))));
  router.get("/api/transactions/:requestId", (req, res) => {
    const record = gateway.payments.require(req.params.requestId);
    res.json({ ...paymentView(record), events: gateway.store.listEvents(record.request.id).map(eventView) });
  });

  router.get("/api/settings", (_req, res) => {
    res.json({
      version: APP_VERSION,
      environment: config.appEnv,
      network: "Fiber local Devnet",
      gateway: {
        address: `http://${config.host}:${config.port}`,
        invoiceExpirySeconds: config.invoiceExpirySeconds,
        paymentWaitMs: config.paymentWaitMs,
        rpcTimeoutMs: config.rpcTimeoutMs,
        rateLimitPerMinute: config.rateLimit,
      },
      demoPayer: { enabled: config.demoPayerEnabled, blockedBy: config.demoPayerBlockedBy },
      database: databaseHealth(gateway),
      prices: gateway.catalog.publicView().map(({ id, name, priceCkb, priceShannons }) => ({ id, name, priceCkb, priceShannons })),
    });
  });

  return router;
}
