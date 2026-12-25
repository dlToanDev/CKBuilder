# Fiber API Pay — Week 07

**Pay per request. Build without subscriptions.**

A local API gateway that sells single API requests for small CKB payments over Fiber Network. A request without a payment gets HTTP 402 and a Fiber invoice. After the payment is confirmed by the merchant's node, the same request returns the result.

Everything runs on the local Week 06 Devnet. Devnet CKB has no value.

```text
Client ──HTTP──▶ Gateway (Express + SQLite) ──RPC──▶ Toan3: invoices, payment status
   │
   └──RPC──▶ Toan1 ══channel══▶ Toan2 ══channel══▶ Toan3
             consumer           router             API provider
```

The three nodes are called Toan1, Toan2 and Toan3 here. They are the same nodes as Alice, Bob and Charlie in the Week 06 report.

## Start

Requirements: Ubuntu, Node.js 22.12 or newer, Docker, and the Fiber Forge network `week06-clean` from Week 06.

**1. Start the Devnet.** Its containers do not start by themselves after a reboot. This starts the existing ones and keeps their data:

```bash
P=fiber-forge-week06-clean-e97719
docker start $P-ckb-1 && sleep 4 && docker start $P-node0-1 $P-node1-1 $P-node2-1
```

**2. Install and check.**

```bash
cd reports/week07
npm ci
npm run network:health
```

**3. Build and run.**

```bash
npm run build
npm start          # http://127.0.0.1:3070
```

For development with live reload, use `npm run dev` instead of step 3.

Settings are optional. Copy `.env.example` to `.env` to change ports, prices or node addresses.

## Commands

| Command | What it does |
|---|---|
| `npm run network:health` | Checks nodes and channels, without the gateway |
| `npm run consumer` | Buys results from all four APIs automatically |
| `npm run demo:01` … `demo:06` | Six demonstrations, one for each screenshot |
| `npm run demo:all` | All six, one after another. Stops at the first failure |
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm test` | Unit tests |
| `npm run test:integration` | Real HTTP app and SQLite with a **simulated** Fiber node |
| `npm run test:devnet` | **Real** payments on the Devnet, about 0.11 CKB per run |

Run `npm run build` once before the demos, and again after a code change. A demo uses the gateway that is already running, or starts one for itself. `demo:05` and `demo:06` keep the gateway open for the browser until you press Ctrl+C.

## Lessons

| Screenshots | Topic | Demos |
|---|---|---|
| [01](./images/01_gateway_payment_required/) | API gateway and HTTP 402 Payment Required | `demo:01`, `demo:02` |
| [02](./images/02_fiber_micropayment/) | Fiber micropayments | `demo:03` |
| [03](./images/03_security_reliability/) | Security and payment reliability | `demo:04` |
| [04](./images/04_fiber_api_pay/) | Developer dashboard and complete MVP | `demo:05`, `demo:06` |

All lessons share one codebase:

| Folder | Content |
|---|---|
| `src/` | Gateway, payment workflow, database and command-line client |
| `frontend/` | React dashboard and playground |
| `tests/` | Unit, integration and Devnet tests |
| `docs/` | Technical documents |
| `images/` | Six screenshots, grouped by lesson |

## Documents

- [Architecture](./docs/architecture.md)
- [API reference](./docs/api-reference.md)
- [Security](./docs/security.md)
- [Implementation log and test results](./docs/implementation-log.md)
- [Weekly report](./weekly_report.md)

## Known issues

- `src/fiber/week06.ts` imports code from `reports/week06`, so that folder must stay in place.
- fnn 0.9.0-rc7 does not report the route of a payment. The gateway works it out from the channels and the fee, and shows "Not proven" when it cannot.
- The routing fee is known only to the payer. It is read from Toan1's node, so a payment from another wallet has no fee or duration.
- Week 07 uses TypeScript 6.0, because `typescript-eslint` 8 does not support version 7 yet. Week 06 uses version 7.
- The browser console logs "402 (Payment Required)" for each unpaid request. This is the expected answer, not a fault.
