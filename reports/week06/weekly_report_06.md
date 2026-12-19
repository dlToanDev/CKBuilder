# CKBuilder — Week 06 Technical Report

**Fiber Network & Payment Channels**

| Field | Details |
|---|---|
| Participant | Hoang Anh Toan |
| Programme | Community Keeps Building — Builder Track |
| Reporting period | 11–18 December 2026 |
| Environment | Local Fiber Forge Devnet · Three Fiber nodes · TypeScript |

## 1. Overview

This week I worked with Fiber payment channels and built a simple checkout application. After handling CKB assets in Week 05, I wanted to understand how payments work through channels and how a merchant confirms an order.

I used three local nodes: Alice as the customer, Bob as the forwarder, and Charlie as the merchant. Alice and Charlie have no direct channel.

| Exercise | Work completed |
|---|---|
| [01 — Fiber Topology](./01_fiber_topology/) | Channels and a payment through Bob |
| [02 — Payment Service](./02_payment_service/) | Invoices, payments and validation |
| [03 — Liquidity and Fees](./03_liquidity_fees/) | Liquidity correction and fee calculation |
| [04 — Payment Reliability](./04_payment_reliability/) | Retries, pending payments and duplicates |
| [05 — Order Payment](./05_order_payment/) | Orders verified by the merchant |
| [06 — Fiber Checkout](./06_fiber_checkout/) | Browser checkout and QR code |

All payments used local Devnet CKB. Screenshot and source links accompany each section.

## 2. Development Environment

| Component | Version or configuration |
|---|---|
| Node.js / npm | v22.23.2 / 10.9.8 |
| Fiber node (`fnn`) | 0.9.0-rc7, confirmed on all three nodes |
| Network | Fiber Forge local Devnet, `week06-clean` |
| CKB RPC | `http://127.0.0.1:8300` |
| Fiber RPC | Alice `:8301` · Bob `:8302` · Charlie `:8303`, all on `127.0.0.1` |
| Checkout | `http://127.0.0.1:3060` |
| Application | TypeScript backend · HTML, CSS and JavaScript frontend · `qrcode` |

Each channel was opened with 2,000 CKB; the captured topology showed 1,901 CKB available on the opener's side.

The setup opens channels sequentially to avoid competing for Bob's wallet Cell. It waits for funding confirmations and for Alice to learn about Bob's channel to Charlie through gossip.

## 3. Fiber Topology and a Multi-hop Payment

```text
Alice (customer) ── Bob (forwarder) ── Charlie (merchant)
       ChannelReady        ChannelReady
```

Before paying, I checked channel readiness, gossip and outbound liquidity. A `dry_run` found a route without sending funds.

Charlie then created a 10 CKB invoice. Alice paid it and reported `Success`; Charlie reported `Paid`. The fee was 0.01 CKB.

| Channel side | Before | After | Change |
|---|---:|---:|---:|
| Alice → Bob: Alice's balance | 1,901 CKB | 1,890.99 CKB | −10.01 CKB |
| Alice → Bob: Bob's balance | 0 CKB | 10.01 CKB | +10.01 CKB |
| Bob → Charlie: Bob's balance | 1,901 CKB | 1,891 CKB | −10 CKB |
| Bob → Charlie: Charlie's balance | 0 CKB | 10 CKB | +10 CKB |

Bob received 10.01 CKB and forwarded 10 CKB, keeping the fee. These balance changes helped verify the route because this version's `get_payment` response does not include it.

**Evidence:** [Topology and balance changes](./01_fiber_topology/images/01_fiber_topology.png) · [Source](./01_fiber_topology/src/topology.ts)

## 4. Payment Service and Invoice Validation

I wrote a service for invoice creation, decoding, payment submission and status checks. Amounts use `bigint` in shannons to preserve eight decimal places.

For the recorded 10 CKB payment, `send_payment` first returned `Created`. The service waited for `Success` and checked Charlie's invoice for `Paid` before confirming completion.

Validation covered invalid amounts, the demo's 1,000 CKB limit, malformed invoices, a modified checksum, expiry and an unavailable RPC endpoint. The node also rejected an expired invoice when called directly.

I corrected a prefix check that required `fibd1`. Devnet invoices start with `fibd`, followed by the amount and encoded data, so other amounts were incorrectly rejected. A regression test now covers this.

**Evidence:** [Payment and validation results](./02_payment_service/images/02_payment_service.png) · [Payment service](./02_payment_service/src/payment-service.ts)

## 5. Directional Liquidity and Routing Fees

Bob had roughly 997,901 CKB in his on-chain wallet, but only 20.02 CKB available to send through his channel to Alice.

A dry run for 30.02 CKB returned `no path found`. Alice paid Bob 11 CKB, covering the 10 CKB shortfall with a 1 CKB buffer. Bob's outbound balance rose to 31.02 CKB, and the same probe succeeded. The requested 30.02 CKB was not sent.

Bob's advertised fee was 1,000 parts per million (0.1%), calculated in shannons with upward rounding:

```text
forwarding fee = ceil(amount forwarded × fee rate / 1,000,000)

10 CKB at 1,000 ppm → 0.01 CKB
```

The formula, dry-run estimate, final payment fee and balance change all agreed: Alice spent 10.01 CKB and Charlie received 10 CKB.

**Evidence:** [Liquidity correction and fee comparison](./03_liquidity_fees/images/03_liquidity_fees.png) · [Fee calculation](./03_liquidity_fees/src/fees.ts)

## 6. Payment Reliability

The payer checks the payment hash before sending and after an uncertain response. It waits when a payment is pending and avoids sending again when it has already succeeded.

The demonstration recorded 12 passing scenarios: ten Devnet cases, one network timeout and one mock case. Selected results are below.

| Scenario | Recorded behaviour |
|---|---|
| Normal 5 CKB payment | `PAID`; one send |
| Pay the same invoice again | `ALREADY_PAID`; no new send |
| Two concurrent calls for one invoice | Both share one payment run; one send |
| Amount exceeds channel liquidity | `INSUFFICIENT_LIQUIDITY` |
| Invalid or expired invoice | Rejected before sending |
| Bob disables his channel to Charlie | `NO_ROUTE`; channel re-enabled after the test |
| Unreachable RPC endpoint | Three attempts, then `RPC_UNAVAILABLE`; no send |
| Hold invoice remains unsettled | `PENDING`; another call does not resend |
| Charlie settles the hold invoice | A later check returns `ALREADY_PAID` |
| Timeout after acceptance, using a mock | Status checks find the payment; one send in total |

For a real pending case, Charlie withheld a hold invoice's preimage. Alice's payment stayed `Inflight` until Charlie settled it.

I used mocks to reproduce timeouts before and after acceptance. They check whether a retry is needed and whether status checks prevent another send.

Concurrent requests share one run within a payer instance. Multiple workers would need shared coordination.

**Evidence:** [Reliability scenarios](./04_payment_reliability/images/04_payment_reliability.png) · [Reliable payer](./04_payment_reliability/src/reliable-payer.ts) · [Mock tests](./tests/unit/reliable-payer.test.ts)

## 7. Order Payment and Checkout

The product is a 10 CKB Developer Event Ticket:

```text
CREATED → AWAITING_PAYMENT → PAID
                  └──────→ EXPIRED
```

The backend sets the price and creates Charlie's invoice. An order becomes `PAID` only after Charlie reports `Paid` for the matching amount.

Order `ord_6c36d1a8` became `PAID` after verification. A repeated check returned `changed=false`, and another payment request made no new send. Order `ord_cb9b20d0` expired unpaid.

Before renewing an invoice, the service checks Charlie's node in case it was paid just before expiry.

Finally, I built a simple checkout page using the payment and order services. It displays the invoice and QR code. The Devnet test button pays through Alice; a separate merchant check confirms the order.

The screenshot shows order `ord_abb2303c` paid for 10 CKB. Fiber RPC calls stay in the backend at `127.0.0.1:3060`.

Orders use a local JSON store. A production version would need transactional storage and a customer wallet instead of the Devnet payer.

**Evidence:** [Order lifecycle](./05_order_payment/images/05_order_payment.png) · [Paid checkout](./06_fiber_checkout/images/06_fiber_checkout.png) · [Order service](./05_order_payment/src/order-service.ts) · [Checkout backend](./06_fiber_checkout/src/server.ts)

## 8. Verification

On 18 December, I reran:

```bash
cd reports/week06
npm run typecheck
npm test
```

TypeScript checking and all **22 unit tests passed**, with no failures or skipped tests. They cover amounts, fees, invoice validation, orders, persistence and retries; some use mock nodes.

Read-only queries confirmed `fnn 0.9.0-rc7` and `ChannelReady` channels on all three nodes. Charlie's invoice statuses matched the two paid orders and one expired order above.

The [five Devnet/API tests](./tests/devnet/devnet.test.ts) were not rerun during this review because they create orders and send payments. They are excluded from the 22 passing tests.

## 9. What I Learned and Next Steps

I learned that having enough CKB in a wallet does not mean a channel has enough liquidity. The sending side of each channel must have enough available funds. Bob's reverse-payment example made this easier to understand.

I also learned that a timeout does not always mean a payment has failed. Checking the node before retrying helps avoid another send while the original payment is still pending.

For the checkout, I kept payment confirmation on the merchant's side. The browser displays the result after Charlie verifies the invoice and amount.

Next, I plan to test alternative routes, concurrent orders and recovery after a restart. Channel closure, dispute handling and public-network deployment remain outside this week's work.

Feedback on payment recovery and invoice renewal near expiry would be especially useful before extending the checkout.
