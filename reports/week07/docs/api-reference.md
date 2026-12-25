# API reference

Base address: `http://127.0.0.1:3070`. Bodies and answers are JSON.

## Paid APIs

| Endpoint | Body | Price |
|---|---|---|
| `POST /api/v1/text-stats` | `{"text": "…"}` | 0.01 CKB |
| `POST /api/v1/json-format` | `{"json": "…", "indent": 2}` | 0.02 CKB |
| `POST /api/v1/hash` | `{"data": "…"}` | 0.03 CKB |
| `POST /api/v1/convert` | `{"value": 1, "from": "km", "to": "m"}` | 0.05 CKB |

The proposed prices work unchanged: the channels have a minimum of 0, and Toan2's fee of 0.1% on 0.01 CKB is 1,000 shannons.

### Headers

| Header | Use |
|---|---|
| `X-Client-Key` | Your secret, 16 to 128 characters. Without it the gateway creates one and returns `clientKey` |
| `Idempotency-Key` | Makes the first call safe to repeat. Same key and body: same request and invoice |
| `X-Request-Id` | Collects the result of an earlier request. The body must be the same |
| `X-Payment-Hash` | Optional. Refused if it belongs to another request |

### Unpaid: HTTP 402

```json
{
  "error": "PAYMENT_REQUIRED",
  "message": "Pay the invoice, then send the same request again with X-Request-Id and X-Client-Key.",
  "requestId": "req_…",
  "clientKey": "…",
  "api": "text-analytics",
  "status": "PAYMENT_REQUIRED",
  "amountCkb": "0.01",
  "amountShannons": "1000000",
  "invoice": "fibd1000000…",
  "paymentHash": "0x…",
  "expiresAt": "…"
}
```

### Paid: HTTP 200

`requestId`, `api`, `status`, `replayed` (true when the result was stored earlier), `result` and `receipt`.

## Payments

| Endpoint | Use | Client key |
|---|---|---|
| `GET /api/payments/:requestId` | Stored payment state | required |
| `POST /api/payments/:requestId/verify` | Asks Toan3's node now | required |
| `POST /api/demo/pay` with `{"requestId": "…"}` | Toan1 pays. Devnet only | required |

## Operator views, without login

| Endpoint | Returns |
|---|---|
| `GET /health` | 200, or 503 if the database or Toan3's node is down |
| `GET /api/catalog` | APIs, prices and samples |
| `GET /api/network/status` | Nodes, channels and problems; 503 if no node answers |
| `GET /api/dashboard/stats` | Totals |
| `GET /api/dashboard/activity?range=1h\|24h\|7d` | Chart data |
| `GET /api/transactions?status=&api=&search=&page=&pageSize=` | Request list |
| `GET /api/transactions/:requestId` | One request with its events |
| `GET /api/settings` | Settings without secrets |
| `GET /docs` | Documentation page |

## Errors

`{"error": "CODE", "message": "…"}`. All codes and their HTTP status are in [`src/gateway/error-codes.ts`](../src/gateway/error-codes.ts), and the `/docs` page shows the same table.

This is the project's own use of HTTP 402. It does not implement x402 or another payment standard.
