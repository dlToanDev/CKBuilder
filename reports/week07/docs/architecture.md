# Architecture

## Parts

| Folder | Responsibility |
|---|---|
| `src/config` | Reads and validates the settings, decides whether the demo payer may run |
| `src/fiber` | Node access, network status, payer-side details. `week06.ts` is the only link to Week 06 |
| `src/payments` | State machine, request binding, payment workflow, demo payer |
| `src/database` | SQLite schema and every write to it |
| `src/services` | The four APIs, the price catalog, dashboard queries, logging |
| `src/routes`, `src/middleware`, `src/gateway` | HTTP endpoints, limits, errors, wiring |
| `src/cli` | Automated consumer and the demo commands |
| `frontend/src` | React dashboard. It imports response types from the backend |

## Reused from Week 06

RPC client and error types, amount conversion, invoice decoding, fee formula, liquidity reader, and `ReliablePayer`. They are imported, not copied.

## Request workflow

1. The gateway validates the input. Invalid input creates nothing.
2. It stores the request with its price, payload hash and owner.
3. Toan3's node creates an invoice. Its signed description contains the request ID and the start of the payload hash.
4. The client gets HTTP 402 and pays the invoice through its own node.
5. The client repeats the request with `X-Request-Id`.
6. The gateway asks **Toan3's** node for the invoice. It must be `Paid`, with the expected hash, amount and description.
7. One caller claims the execution, runs the API on the stored payload and stores the result.
8. Later repeats return the stored result.

A background check asks about open invoices once per second. It notices payments from other wallets and expired invoices.

## States

```text
CREATED → PAYMENT_REQUIRED → PAYMENT_PENDING → PAID → EXECUTING → COMPLETED
```

| Extra transition | When |
|---|---|
| `PAYMENT_REQUIRED → PAID` | The first check after an external payment already sees it settled |
| `PAYMENT_PENDING → PAYMENT_FAILED` | The payer's node confirms the failure |
| `PAYMENT_FAILED → PAYMENT_PENDING` or `PAID` | The invoice is still valid and is paid later |
| any unpaid state `→ EXPIRED` | Toan3's node reports the invoice as expired |
| `EXECUTING → EXECUTION_FAILED → EXECUTING` | The API failed or the gateway stopped; retry is free |

A change is an `UPDATE` that checks the current state, together with an event row, in one transaction. Other transitions throw `INVALID_STATE`.

## Tables

| Table | Key rules |
|---|---|
| `api_requests` | Unique ID; unique idempotency key per client |
| `invoices` | Payment hash is the primary key; one invoice per request |
| `payments` | Payment hash is the primary key; one payment per request |
| `api_executions` | One row per request, with the number of runs |
| `request_events` | Append-only history |

Amounts are stored as text and calculated with `BigInt`.

## Settlement time

It runs from the payment's `created_at` on Toan1's node to the moment the gateway sees `Paid` on Toan3's node. fnn returns the same value for `created_at` and `last_updated_at`, so the node alone cannot give a duration. If the gateway had not checked the invoice within the last two seconds, the duration stays empty.
