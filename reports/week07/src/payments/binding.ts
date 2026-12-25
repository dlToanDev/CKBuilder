// Hashes that tie a payment to one request, one payload and one client.

import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { ApiId } from "../types/domain.js";

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/** JSON with sorted object keys, so {"a":1,"b":2} and {"b":2,"a":1} hash the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** The API id is part of the hash: the same body sent to another API is another payload. */
export function hashPayload(apiId: ApiId, payload: unknown): string {
  return sha256(`${apiId}\n${canonicalJson(payload)}`);
}

export const newRequestId = () => `req_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
export const newClientKey = () => `ck_${randomBytes(24).toString("base64url")}`;
/** Only this hash is stored; the client key itself never reaches the database. */
export const hashClientKey = (clientKey: string) => sha256(`client-key\n${clientKey}`);

/** Goes into the signed invoice, so the invoice itself names the request it is for. */
export function invoiceDescriptionFor(requestId: string, payloadHash: string): string {
  return `fiber-api-pay ${requestId} ${payloadHash.slice(0, 16)}`;
}
