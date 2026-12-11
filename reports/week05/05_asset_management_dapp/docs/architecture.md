# Architecture: CKBuilder Asset Manager

## Processes and trust boundaries

```text
┌──────────────────────────── Browser (untrusted UI) ────────────────────────────┐
│  React app (src/)                                                               │
│   • builds + completes transactions with CCC using PUBLIC data only             │
│   • DevWalletSigner = SignerCkbPublicKey (no private key)                       │
└───────────────┬───────────────────────────────────────┬─────────────────────────┘
                │ same origin http://127.0.0.1:5173      │
                │  /rpc/*                                │  /devwallet/*
┌───────────────▼──────────────┐         ┌───────────────▼─────────────────────────┐
│ Vite dev / preview server    │         │ server/devwallet.ts  (127.0.0.1:5174)    │
│  proxy → 127.0.0.1:8114      │         │  • keys from ~/.config/offckb (600)      │
│  security headers            │         │  • allow-list #5–#8, Origin check        │
└───────────────┬──────────────┘         │  • ckb_dev + genesis check per signature │
                │                        └───────────────┬─────────────────────────┘
┌───────────────▼────────────────────────────────────────▼─────────────────────────┐
│ OffCKB Devnet node  (chain ckb_dev, genesis 0xb15fa8a5…04be)                      │
└──────────────────────────────────────────────────────────────────────────────────┘
```

The browser never talks to anything but its own origin (`connect-src 'self'`). Keys never cross
the dev-wallet boundary: only the unsigned transaction goes in and the signed transaction comes out.

## Transaction flow

```text
user input ──validate──► builder (services/*) ──► TransferPreview / summary rows
                                                     │
                     ConfirmDialog (typed text for melt) ◄─ phase "review"
                                                     │ confirm
                         identifyNetwork() again ── mismatch? → abort, nothing signed
                                                     │
                        DevWalletSigner.signOnlyTransaction ── POST /devwallet/sign
                                                     │
                     duplicate hash? → abort ── client.sendTransaction
                                                     │
                          poll get_transaction (2 s, ≤ 3 min) → committed / rejected
                                                     │
                                       refresh account data
```

`useTxFlow` keeps a `busy` ref from build to commit, so a double click or a second form cannot
start a parallel transaction. `canStart(phase)` is the pure guard and is unit-tested.

## Data loading

- `loadAccount(client, lock)` reads up to 400 live cells by lock and classifies each as plain,
  sUDT, xUDT, Spore, Cluster, DAO deposit, DAO withdrawing, or other. *Spendable* means plain cells
  only; *occupied* is the sum of each cell's minimum size.
- Tokens are grouped by `type.hash()`. Metadata comes from a local registry keyed by that hash,
  so a look-alike token cannot reuse a symbol.
- Spores are found with the SDK's `findSpores` using the Devnet Spore script info (data2), which
  decodes `SporeData` (`decodeSporeCellData` wraps `unpackToRawSporeData` for single cells). Content is converted to a `SafeContent` union before rendering.
- DAO positions use block headers: the deposit header for a deposit; for withdrawing cells, the
  deposit header (found by the block number stored in data) plus the phase-1 header. Maturity
  compares the tip epoch with the minimal since.
- Async results are stored together with the request key (`lock hash : refresh counter`), so
  stale responses are ignored and loading state is derived instead of set inside effects.

## Spore specifics

The Devnet Spore v2 contracts require co-build witnesses. `buildMintSpore`, `buildTransferSpore`
and `buildMeltSpore` call the official `@ckb-ccc/spore` builders with Devnet `scriptInfo` and
`cobuild: true`. Mint creates public Spores (no Cluster), because minting into a Cluster also
requires proof of Cluster ownership. Lesson 03 covers that path.

## Testing layers

| Layer | File | Network | Broadcasts |
| --- | --- | --- | --- |
| Unit | `tests/unit.test.ts` | none | no |
| Integration | `tests/integration.test.ts` | Devnet | no (estimate_cycles dry runs) |
| Browser smoke | `scripts/smoke.ts` | Devnet via app | no, except `--ui-transfer` once |
| Final gate | `scripts/verify-final.ts` | Devnet + production preview | no |
