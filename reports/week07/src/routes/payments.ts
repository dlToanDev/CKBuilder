import { Router } from "express";
import { z } from "zod";
import type { Gateway } from "../gateway/context.js";
import { GatewayError } from "../gateway/errors.js";
import { limitPerMinute, requireJson, sameOriginOnly } from "../middleware/http.js";
import { paymentView } from "../payments/views.js";
import { readHeader, RequestId } from "./paid-api.js";

const parseId = (value: unknown): string => {
  const parsed = RequestId.safeParse(value);
  if (!parsed.success) throw new GatewayError("NOT_FOUND", "Unknown request");
  return parsed.data;
};

export function paymentRoutes(gateway: Gateway): Router {
  const router = Router();

  // Stored state only. Use /verify to make the gateway ask the merchant node.
  router.get("/api/payments/:requestId", (req, res) => {
    const id = parseId(req.params.requestId);
    gateway.payments.requireOwned(id, readHeader(req, "X-Client-Key"));
    res.json(paymentView(gateway.payments.require(id)));
  });

  router.post("/api/payments/:requestId/verify", limitPerMinute(gateway.config.rateLimit.api), async (req, res) => {
    const id = parseId(req.params.requestId);
    gateway.payments.requireOwned(id, readHeader(req, "X-Client-Key"));
    res.json(paymentView(await gateway.payments.verify(id)));
  });

  router.post("/api/demo/pay", limitPerMinute(gateway.config.rateLimit.demoPay), sameOriginOnly, requireJson, async (req, res) => {
    if (!gateway.demoPayer) {
      throw new GatewayError("DEMO_PAYER_DISABLED", `The Devnet demo payer is off: ${gateway.config.demoPayerBlockedBy}`);
    }
    const body = z.strictObject({ requestId: RequestId }).safeParse(req.body);
    if (!body.success) throw new GatewayError("INVALID_INPUT", "Send { \"requestId\": \"req_…\" }");
    gateway.payments.requireOwned(body.data.requestId, readHeader(req, "X-Client-Key"));
    const { outcome, sends, record } = await gateway.demoPayer.pay(body.data.requestId);
    res.json({ outcome, sends, payer: "Toan1 (Devnet only)", payment: paymentView(record) });
  });

  return router;
}
