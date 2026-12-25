# Implementation log

Facts recorded during the implementation on 25 December 2026. Personal reflections belong in `weekly_report.md`.

## Starting point

| Item | Found |
|---|---|
| System | Ubuntu 24.04.5, Node.js 22.23.2, npm 10.9.8 |
| Week 06 checks | Type check passed, 22 of 22 unit tests passed |
| Devnet | `week06-clean` existed, but its four containers were stopped. Started with `docker start`; nothing was reset or upgraded |
| Fiber | `fnn 0.9.0-rc7` on three nodes, both channels `ChannelReady`, no direct Toan1–Toan3 channel |
| CKBuilder Handbook | Not in the repository, and its text was not found online. The structure follows the task and the earlier weeks |

## Decisions

| Decision | Reason |
|---|---|
| Import Week 06 code instead of copying it | One tested version of the RPC client and the payer |
| Keep the proposed prices | A dry run and real payments of 0.01 CKB succeeded |
| Client key instead of accounts | Binds a request to a client without a login |
| Ask the merchant node even after the expiry time | An invoice may be paid in its last second |
| Own SVG and CSS charts | Two simple charts do not need a chart library |
| TypeScript 6.0 | `typescript-eslint` 8 requires a version below 6.1 |
| Four lessons instead of the six in the task | Requested by the author; all six demos and screenshots are kept |
| No dark theme | Optional in the task |

## Problems found and fixed

| Problem | Fix |
|---|---|
| fnn returns the same `created_at` and `last_updated_at`, so there is no payment duration | The gateway measures until it sees `Paid` on Toan3's node |
| A slow answer from the merchant could overwrite the stored status `Paid` | The update leaves `Paid` untouched |
| A receipt had no duration when the background check saw the payment first | The receipt waits for the running lookup; covered by a test |
| The content security policy blocked fonts that Vite had inlined | Inlining is switched off |
| Check marks in the payment progress were white on white | Colors corrected after looking at the rendered page |

## Test results

Last complete run: 25 December 2026, after the last source change.

| Check | Result | Status |
|---|---|---|
| `npm run typecheck` | No errors | PASS |
| `npm run lint` | No errors | PASS |
| `npm run build` | Completed | PASS |
| `npm test` | 45 of 45 | PASS |
| `npm run test:integration` (fake Fiber node) | 36 of 36 | PASS |
| `npm run test:devnet` (real payments) | 11 of 11 | PASS |
| `npm run demo:all` (real payments) | 6 of 6 demos | PASS |
| Week 06 unit tests, run again | 22 of 22 | PASS |
| Browser check in Chrome at 1920, 1440 and 390 px | All pages open, no horizontal overflow, full payment flow works | PASS |
| `npm audit --omit=dev` | 0 vulnerabilities | PASS |
| Six submission screenshots | Taken by the author; request IDs and payment hashes compared with the database | PASS |
| Payment from a wallet outside this Devnet | Not tested | NOT RUN |
| Browsers other than Chrome | Not tested | NOT RUN |

## Ideas for Week 08

- Refunds for paid requests whose API keeps failing.
- A second route to Toan3, and what happens when Toan2 is offline.
- Hold invoices: take the money only after the API has succeeded.
- A login for the operator views and a payer that is a separate process.
- Fiber testnet instead of the local Devnet.
