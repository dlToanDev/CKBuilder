# CKBuilder — Week 07 Technical Report

**Fiber API Pay: Pay-per-request APIs on Fiber Network**

| Field | Details |
|---|---|
| Participant | Hoang Anh Toan |
| Programme | Community Keeps Building — Builder Track |
| Reporting period | 19–25 December 2026 |
| Environment | Local Fiber Forge Devnet · Three Fiber nodes · TypeScript |

## 1. Overview

In Week 06, I worked on a checkout page for a single product. This week's project uses the same payment flow for web APIs. A client pays a small amount of CKB for each request and does not need an account or a monthly plan.

The code was built with AI assistance on top of the Week 06 payment modules. I ran the six demonstrations on my local Devnet, bought an API result in the browser and took the screenshots linked below.

| Part | Content |
|---|---|
| [01 — Gateway and HTTP 402](./images/01_gateway_payment_required/) | Network status and invoices for unpaid requests |
| [02 — Fiber Micropayment](./images/02_fiber_micropayment/) | A 0.03 CKB payment through a routing node |
| [03 — Security and Reliability](./images/03_security_reliability/) | Replay protection, duplicate requests and recovery |
| [04 — Fiber API Pay](./images/04_fiber_api_pay/) | Dashboard and API playground |

All payments used Devnet CKB, which has no monetary value.

## 2. Environment and Network

| Component | Version or configuration |
|---|---|
| Node.js / npm | v22.23.2 / 10.9.8 |
| Fiber node (`fnn`) | 0.9.0-rc7 on all three nodes |
| Network | Fiber Forge local Devnet, `week06-clean` |
| Backend | TypeScript, Express, SQLite |
| Frontend | React, Vite, Tailwind CSS |
| Application | `http://127.0.0.1:3070` |

The nodes are the ones used in Week 06, where they were called Alice, Bob and Charlie. I named them Toan1, Toan2 and Toan3 for this project.

```text
Toan1 (API consumer) ── Toan2 (router) ── Toan3 (API provider)
            ChannelReady          ChannelReady
```

Toan1 and Toan3 share no channel, so Toan2 has to forward every payment. Both channels were ready in each direction before the demonstrations started.

**Evidence:** [Nodes, channels and gateway health](./images/01_gateway_payment_required/01_gateway_setup.png)

## 3. Requesting Payment with HTTP 402

HTTP status 402 means "Payment Required". When a request arrives without a payment, the gateway checks the input, stores the request and asks Toan3's node for an invoice. The client receives this invoice instead of the API result.

| API | Endpoint | Price |
|---|---|---:|
| Text Analytics | `/api/v1/text-stats` | 0.01 CKB |
| JSON Formatter | `/api/v1/json-format` | 0.02 CKB |
| SHA-256 Hash | `/api/v1/hash` | 0.03 CKB |
| Unit Converter | `/api/v1/convert` | 0.05 CKB |

In my run, request `req_999d305b…` received a 0.01 CKB invoice, and Toan3's node reported it as `Open`. Repeating the request without paying returned 402 again. Invalid input was rejected with HTTP 400 before any invoice was created.

After paying, the client sends the same request again with its request ID and client key. The gateway compares the API and the request body with the stored request before it returns the result.

This is the project's own use of status 402; it does not implement x402 or another payment standard.

**Evidence:** [Unpaid request and invoice](./images/01_gateway_payment_required/02_payment_required.png) · [Route handler](./src/routes/paid-api.ts)

## 4. A Micropayment Through Two Channels

The third demonstration paid 0.03 CKB for the SHA-256 API. A dry run first confirmed that a route existed and estimated the fee. Toan1 then paid the invoice. Toan1's node reported `Success`, and Toan3's node reported `Paid`.

| Channel side | Before | After | Change |
|---|---:|---:|---:|
| Toan1, to Toan2 | 1821.05112 CKB | 1821.02109 CKB | −0.03003 CKB |
| Toan2, from Toan1 | 79.94888 CKB | 79.97891 CKB | +0.03003 CKB |
| Toan2, to Toan3 | 1832.12 CKB | 1832.09 CKB | −0.03 CKB |
| Toan3, from Toan2 | 68.88 CKB | 68.91 CKB | +0.03 CKB |

Toan2 received 0.03003 CKB, forwarded 0.03 CKB and kept 0.00003 CKB. This agrees with the advertised rate of 1,000 parts per million:

```text
3,000,000 shannons × 1,000 / 1,000,000 = 3,000 shannons = 0.00003 CKB
```

The payment took 288 ms from submission to verification. All nodes ran on one computer, so this is not a benchmark for a public network. Once the channels are open, a payment does not need its own on-chain transaction. This is why such small prices can work.

The gateway asks only Toan3's node to confirm a payment. It does not accept a `Success` message from the payer as proof. The invoice must be `Paid`, and its payment hash, amount and description must match the stored request.

**Evidence:** [Payment and balance changes](./images/02_fiber_micropayment/01_fiber_micropayment.png) · [Payment service](./src/payments/payment-service.ts)

## 5. Security and Payment Reliability

Each request passes through a fixed set of states stored in SQLite:

```text
CREATED → PAYMENT_REQUIRED → PAYMENT_PENDING → PAID → EXECUTING → COMPLETED
```

Expired invoices, failed payments and failed executions have their own states. The table shows the main cases.

| Case | Behaviour |
|---|---|
| Payment for request A is used for request B | Rejected: `PAYMENT_HASH_MISMATCH` |
| A paid request is sent again with other input | Rejected: `PAYLOAD_MISMATCH` |
| Another client asks for the result | Rejected: `NOT_REQUEST_OWNER` |
| Ten simultaneous retries of a paid request | The stored result is returned; the API runs once |
| The first request is repeated with the same `Idempotency-Key` | The same request and invoice are returned |
| The reply to a payment call is lost | The payer checks its node before sending again |
| The gateway stops during execution | After a restart, the client can retry without a new payment |

The first four cases were tested on the running gateway with a real Devnet payment, and all four checks passed. The demonstration also ran 24 of the integration tests, which cover the other cases. These tests use a simulated Fiber node, because it is hard to create lost replies and wrong amounts with real nodes. The output labels the two groups separately.

The single-execution rule has one exception. If the gateway stops during an execution, the API may run again after the restart. This is safe for the four current APIs because they only calculate a result from their input. An API that changes data would need extra protection.

**Evidence:** [Security and reliability results](./images/03_security_reliability/01_security_reliability.png) · [State machine](./src/payments/state-machine.ts) · [Tests](./tests/integration/security-reliability.test.ts)

## 6. Dashboard and Playground

The dashboard calculates its figures from the payment records in SQLite. When I took the screenshot, it showed:

| Metric | Value |
|---|---:|
| Total requests | 18 |
| Paid requests | 15 |
| Revenue | 0.36 CKB |
| Routing fees paid by clients | 0.00036 CKB |
| Average settlement time | 247 ms |

The other three requests were still waiting for payment.

In the playground, I sent the text `Nervos CKB` to the SHA-256 API, received an invoice for 0.03 CKB and paid it from the Toan1 test node. The page showed the hash and a receipt after Toan3's node confirmed the payment. Settlement took 206 ms.

A command-line client performs the same steps without a person. It bought one result from each of the four APIs.

**Evidence:** [Dashboard](./images/04_fiber_api_pay/01_developer_dashboard.png) · [Paid request in the playground](./images/04_fiber_api_pay/02_fiber_api_pay_mvp.png) · [Command-line client](./src/cli/consumer.ts)

## 7. Verification

The following checks were run on 25 December 2026. In total, 92 automated tests passed.

| Command | Result |
|---|---|
| `npm run typecheck` and `npm run lint` | No errors |
| `npm run build` | Completed |
| `npm test` | 45 of 45 passed |
| `npm run test:integration` (simulated node) | 36 of 36 passed |
| `npm run test:devnet` (real Devnet payments) | 11 of 11 passed |

The project is a local MVP and is not ready for production:

- It was tested only on a local Devnet. It has no login or TLS, so it should not be exposed to the internet.
- Only one gateway process should use the database, because part of the duplicate protection is kept in memory.
- There are no refunds. If an API fails after payment, the client can retry without paying again.
- `fnn` 0.9.0-rc7 does not report the route of a payment. The gateway works it out from the channels and the fee.

Setup instructions are in the [README](./README.md), and the design is described in the [architecture notes](./docs/architecture.md).

## 8. What I Learned

This week, I learned how to use Fiber payments with a normal backend API. In Week 06, I used them for a checkout page with one product. This time, each API request has its own invoice.

Using HTTP 402 together with Fiber Network to pay for an API was new to me. I learned how an API can return an invoice first and only provide the result after checking the payment.

I also saw that the routing fee stays very small for a small payment. In my demo, a payment of 0.03 CKB went through another node with a fee of only 0.00003 CKB.

I think this payment model could be useful for small API services and AI agents that only want to pay for what they use.

## 9. Challenges and Next Steps

One of the hardest parts for me was understanding how to match each API request with its payment. A payment can be successful, but the gateway still needs to check whether it belongs to the correct request.

In Week 08, I want to test more requests and real Fiber payments at the same time. I want to check what happens on the real nodes when a payment fails or the gateway restarts. This week, most of these cases were tested with a simulated node.

I also plan to improve the documentation so other developers can run and try the project more easily.

I would appreciate any feedback or suggestions for improving Fiber API Pay.
