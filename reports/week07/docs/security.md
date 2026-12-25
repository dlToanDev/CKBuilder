# Security

## What is protected

| Risk | Protection |
|---|---|
| Payment for request A used for request B | Each request has its own invoice; the hash is a primary key; the invoice names the request |
| Paid request reused with other input | Payload hash includes the API and the body |
| Another client collects a result | The client key must match; only its SHA-256 hash is stored |
| Payer claims to have paid | Only Toan3's node can confirm a payment |
| Wrong amount | Compared with the stored price in shannons |
| Two executions | One atomic claim per request |
| Two payments | The payer checks the payment hash before each send. An unknown outcome stays pending |
| Result lost in a crash | Requests are stored; open ones are checked again at startup |
| Another website spends Toan1's funds | Origin check, JSON-only body, and a localhost-only `Host` check |
| Oversized or excessive requests | 64 KB body limit and rate limits |

## Demo payer

It works only if `DEMO_PAYER_ENABLED=true`, `APP_ENV=local-devnet`, and the gateway and all node addresses are loopback. Otherwise the endpoint answers 403. The browser never receives a node key or an RPC address.

## Limits

- No TLS and no operator login. Anyone who can use this computer can read the dashboard. Do not expose the gateway.
- `APP_ENV` does not add protection by itself; it only turns the demo payer off.
- One gateway process per database. Payment and invoice deduplication partly happens in memory.
- Request bodies and results are stored unencrypted in `data/` and are never deleted automatically.
- No refunds. A paid request whose API fails can be retried without a new payment.
- Rate limits are kept in memory and reset when the gateway restarts.
