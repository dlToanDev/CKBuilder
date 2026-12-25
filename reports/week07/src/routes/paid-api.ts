import { Router, type Request } from "express";
import { z } from "zod";
import { shannonsToCkb } from "../fiber/week06.js";
import type { Gateway } from "../gateway/context.js";
import { GatewayError } from "../gateway/errors.js";
import { limitPerMinute, requireJson } from "../middleware/http.js";
import { receiptView } from "../payments/views.js";

const RequestId = z.string().regex(/^req_[0-9a-f]{24}$/);
const ClientKey = z.string().regex(/^[\w.-]{16,128}$/);
const HEADERS = {
  "X-Client-Key": { schema: ClientKey, rule: "16 to 128 letters, digits, dots, dashes or underscores" },
  "Idempotency-Key": { schema: z.string().regex(/^[\x21-\x7e]{1,128}$/), rule: "1 to 128 visible ASCII characters" },
  "X-Request-Id": { schema: RequestId, rule: "a request ID returned by this gateway" },
  "X-Payment-Hash": { schema: z.string().regex(/^0x[0-9a-fA-F]{64}$/), rule: "0x followed by 64 hex digits" },
} as const;

export function readHeader(req: Request, name: keyof typeof HEADERS): string | undefined {
  const value = req.get(name);
  if (value === undefined) return undefined;
  const parsed = HEADERS[name].schema.safeParse(value);
  if (!parsed.success) throw new GatewayError("INVALID_INPUT", `${name} must be ${HEADERS[name].rule}`);
  return parsed.data;
}

/** POST /api/v1/*: the first call answers 402, the same call after payment returns the result. */
export function paidApiRoutes(gateway: Gateway): Router {
  const router = Router();
  const limit = limitPerMinute(gateway.config.rateLimit.api);
  for (const api of gateway.catalog.list()) {
    router.post(api.path, limit, requireJson, async (req, res) => {
      const outcome = await gateway.payments.submit({
        apiId: api.id,
        body: req.body,
        clientKey: readHeader(req, "X-Client-Key"),
        idempotencyKey: readHeader(req, "Idempotency-Key"),
        requestId: readHeader(req, "X-Request-Id"),
        paymentHash: readHeader(req, "X-Payment-Hash"),
      });
      const { request, invoice } = outcome.record;
      res.setHeader("X-Request-Id", request.id);
      res.setHeader("Cache-Control", "no-store");
      if (outcome.kind === "COMPLETED") {
        res.json({
          requestId: request.id,
          api: request.api_id,
          status: request.status,
          replayed: outcome.replayed,
          result: outcome.result,
          receipt: receiptView(outcome.record),
        });
        return;
      }
      res.status(402).json({
        error: "PAYMENT_REQUIRED",
        message: "Pay the invoice, then send the same request again with X-Request-Id and X-Client-Key.",
        requestId: request.id,
        clientKey: outcome.clientKey,
        api: request.api_id,
        status: request.status,
        amountCkb: shannonsToCkb(BigInt(request.amount_shannons)),
        amountShannons: request.amount_shannons,
        invoice: invoice!.invoice,
        paymentHash: invoice!.payment_hash,
        expiresAt: new Date(invoice!.expires_at).toISOString(),
      });
    });
  }
  return router;
}

export { RequestId };
