# CKBuilder — Week 05 Technical Report

| Field | Details |
|---|---|
| Participant | Hoang Anh Toan |
| Programme | Community Keeps Building — Builder Track |
| Reporting period | 4–11 December 2026 |
| Environment | Ubuntu 24.04.5 LTS · OffCKB Local Devnet (`ckb_dev`) · CCC SDK |

## 1. Overview

This week I worked through the main asset types on CKB and then put them together in a small dApp. Everything ran on my local Devnet.

| Exercise | Work completed |
|---|---|
| [01 — Advanced sUDT](./01_advanced_sudt/) | Mint, transfer and supply check for CKBA |
| [02 — xUDT Token](./02_xudt_token/) | Mint, transfer and burn of CKBE |
| [03 — Spore Protocol](./03_spore_protocol/) | Cluster, mint, transfer and melt |
| [04 — Nervos DAO](./04_nervos_dao/) | Deposit, two-phase withdrawal and compensation |
| [05 — Asset Management dApp](./05_asset_management_dapp/) | React + CCC app for all of the above |

I folded the planned "Spore Ownership & Transfer" lesson into Lesson 03. In every lesson, the scripts that send transactions run once and save a record, and the verification scripts only read. Negative tests are dry runs and never broadcast. Screenshots are not embedded in this report. Each lesson keeps them in its `images/` folder, linked at the end of every section.

## 2. Development Environment

| Tool | Version |
|---|---|
| Node.js / npm | v22.23.2 / 10.9.8 |
| OffCKB / CKB Debugger | 0.4.13 / 1.1.1 |
| `@ckb-ccc/core` / `@ckb-ccc/spore` | 1.24.0 / 1.6.17 |
| dApp | React 19.3.1 · Vite 8.4.2 · TypeScript 6.0.3 |

I used separate accounts per lesson (#1–#2 sUDT, #3–#4 xUDT, #5–#6 Spore, #7–#8 DAO) so one lesson could not spend another's cells.

## 3. sUDT and xUDT Tokens

Both tokens have 8 decimals and store the amount as a little-endian `uint128`. The issuer's lock hash goes in the type script args, so only the issuer can mint. xUDT adds 4 bytes of flags; I left them at `0x00000000` (no extensions).

My first attempt failed with `No script information was found for SUdt on ckt`. The OffCKB export lists all three networks, so I now pass only the `devnet` entry to CCC.

| Token | Mint | Transfer |
|---|---|---|
| CKBA (sUDT) | `0x6f99af7c62ea0a48ace037a98c3f397ce6b32a57c6475c098e179eaea802d296`: 10,000 | `0xfa3ce9edefef7a3ee6522ee539cd727eb7371941b733616aa54b3f485a084210`: 2,500 to #2 |
| CKBE (xUDT) | `0x08d7c4fbc7e3dae548dfef0ed2a9139285bfb7f736f5df7d8e6df5950f852e16`: 20,000 | `0xc1df83013ac8aa3164225602bfce29d8f8abbadfff54843fcf11540a9598a8ec`: 5,000 to #4 |

The receivers then tried to move tokens without the issuer:

| Test | CKBA | CKBE |
|---|---|---|
| Transfer the same amount | Accepted | Accepted |
| Burn 1,000 | – | Accepted |
| Output more than input | Rejected (−52) | Rejected (−52) |
| Mint to full supply | Rejected (−52) | Rejected (−52) |

At the end each token had two live cells, and total supply was unchanged: 10,000 CKBA and 20,000 CKBE.

I checked these with `estimate_cycles`, so nothing was sent. The valid sUDT transfer used 1,635,599 cycles and the xUDT burn 1,637,172. Error −52 is the UDT script's amount check, which is what I expected for both rejected cases.

**Screenshots:** [sUDT](./01_advanced_sudt/images/) · [xUDT](./02_xudt_token/images/)

## 4. Spore Protocol

A Spore is a cell whose type script args are its ID and whose data holds the content type, the content and an optional Cluster ID. The ID is derived the same way as a Type ID.

The Spore SDK only knows Testnet and Mainnet, so I load the Devnet scripts myself and add the Cluster cell to the transaction by hand. The Cluster contract also rejected my first mint with error 8 (`InvliadCoBuildWitnessLayout`) until I turned on co-build witnesses. Minting into a Cluster also needs proof that you own it, so the Cluster cell is spent and recreated in the same transaction.

| Step | Transaction | Result |
|---|---|---|
| Create Cluster | `0x5aa2c2e4d3a7bbaee8f28c64f3985effdf351efd53ee9af439ef9690883a2714` | Owner #5 |
| Mint Genesis Pass | `0xb06983542ec6c00cb2a1c6291c05c23aa8c77d405ad38239eb54970942069258` | Kept by #5 |
| Mint Lifecycle Pass | `0x4f1c4a5e5a65a1803c0f85f58960032d01f774535900a535f98b6e87f06c5338` | 256 CKB |
| Transfer #5 → #6 | `0x331fb51febc6762261ad0f34e92b72f4c8bb1b0f497501b25279f93e0c4e80b9` | ID and content unchanged |
| Melt by #6 | `0x732840575ddd232efdc68d3f5f90efa263db03d99d720757ac38fbe2d23d316d` | 255.99999355 CKB recovered |

| Contract test | Result |
|---|---|
| Valid mint and self-transfer | Accepted |
| Broken SporeData | Error 62 |
| Transfer or melt signed by the wrong key | Lock error −31 |
| Changed content / forged ID | Errors 61 / 63 |
| Spend the melted cell again | `Unknown OutPoint` |

I counted a negative test as passed only if the expected script failed with the expected error code. Any other failure, such as a missing dependency or a fee problem, counted as a fail. All five verification steps and 10 unit tests passed. The Genesis Pass is still live with #5, and I reused it in Lesson 05.

**Screenshots:** [Spore Protocol](./03_spore_protocol/images/)

## 5. Nervos DAO

Withdrawing from the DAO takes two transactions. Phase 1 marks the deposit as withdrawing, and phase 2 claims it after at least 180 epochs.

| Step | Transaction | Result |
|---|---|---|
| Deposit | `0x093a287ec2450074d79ee3a298790c1bdcc2fd87a8596e98dfc0f573a07bc4e2` | 10,000 CKB |
| Phase 1 | `0x6f4ea3f7b252c66518bed6546ed1d6db7a43599d49609fea3e735e6916948c10` | 13 blocks later |
| Phase 2 | `0x59d3cf631d05f089b76b380af8674495b2b966ca5ae7f08c618ae797e6147a4b` | 10,000.00472934 CKB received |

The compensation was 0.00473402 CKB. My own formula, the node RPC and CCC all gave the same number.

Waiting 180 epochs on Devnet would take about 19 days. Instead I enabled the node's `IntegrationTest` RPC and used `generate_epochs`, which mined about 330,000 blocks in 15 minutes. I did not touch consensus settings or chain data.

The security tests ran as dry runs against two extra 200 CKB fixture cells:

| Stage | Attack | Result |
|---|---|---|
| Deposit | Non-zero or wrong-length data | Errors −19 / −4 |
| Phase 1 | Changed capacity, missing header, wrong block number | Errors −20 / 2 / −20 |
| Phase 2 | Claim too early | `Immature` |
| Phase 2 | `since` too low or not absolute | Error −17 |
| Phase 2 | Wrong header index or missing header | Error −14 |
| Phase 2 | Signed by #8 / claiming more than allowed | Errors −31 / −15 |

Each stage also had a valid control transaction, and all three were accepted. The final check passed 20/20. One thing I learned here is that maturity is checked by the transaction pool, not the DAO script, so the early-claim test needed `test_tx_pool_accept` instead of `estimate_cycles`.

**Screenshots:** [Nervos DAO](./04_nervos_dao/images/)

## 6. Asset Management dApp

The app shows CKB balances, tokens, Spores, DAO positions and live cells, and it can send transfers, mint and melt Spores, and run DAO withdrawals.

No browser wallet can sign for a private Devnet, and I didn't want keys in the frontend. So the browser only builds transactions, and a small local signing service holds the keys for Accounts #5–#8. It listens on `127.0.0.1` only, rejects requests from other origins and checks the genesis hash again before signing. To keep the earlier tokens safe, the app only displays them; for transfers I minted a separate DEMO token.

| Action | Transaction |
|---|---|
| UI transfer of 25 DEMO, #8 → #5 | `0x6587335c0aa545f31e4a2b5e8021a912b1dac73a14925a586ac50ed1137ba860` |
| UI Spore mint by #7 | `0xc375e793ecfa76122fee6785258dadc8dca105de1c07626bd2247a6f48e419d3` |

Every transaction goes through the same steps: build, show a review dialog with the fee and outputs, sign, send, then wait for it to be committed. Before each signature the app checks it is still on `ckb_dev`. It also blocks double submission, renders Spore content as plain text and asks for typed confirmation before a melt. The production build also has a Content Security Policy and headers that stop it being loaded in an iframe. The final check passed 14/14, including 13 unit tests, 13 integration tests and a 15-step browser test. The setup check showed one SKIPPED item because the signing service was not running at the time.

**Screenshots:** [Asset Management dApp](./05_asset_management_dapp/images/)

## 7. Personal Reflections

Spore was the lesson I enjoyed most. In Week 01 I built my own "digital object" from a Type ID cell, and seeing the real protocol made it clear what mine was missing. The lock decides who owns it, and the type script makes sure nobody changes it.

The xUDT burn test surprised me. I assumed a holder could not change the amount at all without the issuer, but burning is fine. Only creating new tokens is blocked.

The DAO compensation was also smaller than I expected, about 0.005 CKB on 10,000 CKB. It took me a while to see why: compensation stops at phase 1, and mine came only 13 blocks after the deposit.

Most of my debugging time went into getting the SDKs to work with Devnet rather than into the protocols themselves. Building the signing service also helped me understand what a real wallet like JoyID handles for the user. Until now I had only called a signer from code. Here I had to decide where the keys live, who is allowed to ask for a signature, and what to check before signing.

I also liked seeing the early DAO claim fail with `Immature` for a real reason instead of a mocked one. It made the 180-epoch rule feel concrete, and it showed me that some rules are enforced by the node rather than by a script.

## 8. Summary and Next Steps

I finished all five exercises. The biggest takeaway for me is that the real rules live in the type scripts; checks in the client are useful for users but do not protect anything.

Some gaps remain. My Spores are short text only, and I did not try images or Cluster proxy modes. I did not test xUDT extensions either, since both of my tokens use flags `0x00000000`. On Testnet the DAO claim would need about 30 days, and the signing service would have to be replaced by a real wallet through `ccc.SignersController`. All transactions are on my local Devnet.

### Plan for Week 06

Next week I will work on **Fiber Network & Payment Channels**.

I would appreciate feedback on the dApp's signing setup and on whether my Spore and DAO tests miss any important attack cases.
