# CKBuilder

My work for weeks 1–7 of Community Keeps Building, Builder Track. This repository contains a local Devnet app for practising the Cell Model, CCC SDK exercises and a Testnet dApp, JavaScript and Rust contracts, WebAssembly and Molecule exercises, tokens and digital assets on CKB, and payments over Fiber Network. Each week has a report and screenshots as evidence.

Week 1 uses a local **OffCKB Devnet**. Week 2 uses **CKB Testnet** and CCC Playground. Week 3 reads the Testnet transaction from week 2 again, while its contract exercises use **CKB Debugger with local mock transactions**. Week 4 uses a **local Devnet** for Type ID and Molecule, and **Node.js/CKB Debugger** for WASM, the counter and the benchmarks. Week 5 uses **OffCKB Devnet**. Weeks 6 and 7 use a **local Fiber Devnet** with three nodes. No exercise uses Mainnet.

## Weekly reports

| Week | Topics | Report |
|---|---|---|
| 01 | Environment, CKB transfer, Cell Data, CKBT token, TYPE_ID digital object and Lock Script | [Week 1 report](reports/week01/weekly_report.md) |
| 02 | CCC SDK, RPC, building transactions, wallet connection, Cell queries and a CKB transfer dApp | [Week 2 report](reports/week02/weekly_report.md) |
| 03 | Validation Model, Rust, CKB Debugger, hash lock and a Type Script that checks tokens | [Week 3 report](reports/week03/weekly_report.md) |
| 04 | WebAssembly, Type ID, QuickJS counter, cycle optimization and Molecule serialization | [Week 4 report](reports/week04/weekly_report.md) |
| 05 | sUDT, xUDT, Spore, Nervos DAO and an asset management dApp | [Week 5 report](reports/week05/weekly_report_05.md) |
| 06 | Fiber Network: payment channels, invoices, liquidity, fees and a checkout page | [Week 6 report](reports/week06/weekly_report_06.md) |
| 07 | Fiber API Pay: pay-per-request APIs with HTTP 402 and Fiber | [Week 7 report](reports/week07/weekly_report.md) |

## Layout

```text
CKBuilder/
├── ckb-learning-lab/     Web app: CKB transfer, token, DOB, Lock Script
├── hello-world/          Sample JavaScript contract that prints "Hello, World!"
├── reports/
│   ├── week01/           Cell Model and practice on OffCKB Devnet
│   ├── week02/           CCC SDK, wallet app and Testnet dApp
│   ├── week03/           Rust workspace, mock transactions and debugger results
│   ├── week04/           WASM, Type ID, QuickJS counter, benchmarks and Molecule
│   ├── week05/           sUDT, xUDT, Spore, Nervos DAO and asset management dApp
│   ├── week06/           Fiber payment channels, orders and checkout page
│   └── week07/           Fiber API Pay: gateway, dashboard and command-line client
├── quickstart/           Screenshots of the first setup steps
└── README.md             This file
```

The commands below start from the repository root unless stated otherwise. Each project has its own dependencies and commands.

## `ckb-learning-lab/`

The interface is at http://localhost:2507. The backend uses Express and TypeScript. The browser side uses plain HTML, CSS and JavaScript. The `@ckb-ccc/core` library builds and signs transactions.

| File | Purpose |
|---|---|
| `src/server.ts` | Starts the server on `127.0.0.1:2507` and serves the web page and the APIs |
| `src/ckb/client.ts` | Connects to the Devnet RPC |
| `src/ckb/signer.ts` | Signs with the Account #0 key, which is stored outside the repository |
| `src/ckb/token.ts` | Builds sUDT transactions |
| `src/ckb/dob.ts` | Builds digital object Cells with TYPE_ID |
| `src/ckb/lock-script.ts` | Reads the secp256k1 lock and builds transactions that create or spend Cells |
| `src/modules/` | Rules for each exercise: saving history and preventing duplicate submissions |
| `src/routes/` | HTTP routes for DOB and Lock Script |
| `public/index.html` | The tabs of the page |
| `public/app.js` | Token tab, wallet and Devnet connection |
| `public/dob.js` | Digital Object tab |
| `public/lock-script.js` | Lock Script tab |
| `public/style.css` | Page layout, one row per step |
| `tests/` | Offline tests that send no transactions |

The commands and the limits of each module are described in [`ckb-learning-lab/README.md`](ckb-learning-lab/README.md).

Requirements: Node.js 22+, npm, OffCKB and an initialized Devnet. The Learning Lab backend reads the Account #0 key from `~/.config/offckb/devnet-account-0.key`.

Start the Devnet if the node is not running:

```bash
offckb node --daemon
```

Run the app in another terminal:

```bash
cd ckb-learning-lab
npm ci
npm run dev
```

The node's RPC is at http://127.0.0.1:8114. The app listens on the local machine only.

Check TypeScript and run the offline tests from `ckb-learning-lab/`:

```bash
npm run typecheck
npm run test:unit
```

## `hello-world/`

A contract project created with `offckb create`. The contract file is `contracts/hello-world/src/index.ts`. It loads the script, logs `Hello, World!` and returns `0`.

| File | Purpose |
|---|---|
| `contracts/hello-world/src/index.ts` | Contract code |
| `scripts/build-contract.js` | Bundles the TypeScript and compiles it to bytecode |
| `dist/hello-world.bc` | Built bytecode. This folder exists only after `npm run build` |
| `tests/hello-world.mock.test.ts` | Runs the contract in the WebAssembly debugger, without a node |
| `tests/hello-world.devnet.test.ts` | Sends a transaction to Devnet after deployment |

```bash
cd hello-world
npm install
npm run build
npx jest tests/hello-world.mock.test.ts
```

The build needs the `ckb-debugger` command on `PATH`.

## `reports/week01/`

[`weekly_report.md`](reports/week01/weekly_report.md) is the weekly report. The subfolders contain screenshots, source code or notes for each exercise. Transaction hashes and block numbers are recorded in the report with the matching evidence.

| Folder | Exercise | Main evidence |
|---|---|---|
| [`01_environment/`](reports/week01/01_environment/) | Environment setup | Versions of Ubuntu, Node, npm, Git and OffCKB, the Devnet node and the account list |
| [`02_ckb_transfer/`](reports/week01/02_ckb_transfer/) | Transfer of 100 CKB | Balances before and after, transaction committed in block 87 |
| [`03_cell_data/`](reports/week01/03_cell_data/) | Storing data in a Cell | Scripts `src/store-data.ts` and `src/send-transaction.ts`, screenshots of the encoded `Hello CKB!` and the transaction committed in block 799 |
| [`04_fungible_token/`](reports/week01/04_fungible_token/) | CKBT token | 1000 CKBT created, a balance of 980, two transfers of 10 CKBT and one transfer of 15 CKBT, all committed |
| [`05_dob/`](reports/week01/05_dob/) | Digital object | Creating and transferring a TYPE_ID Cell. This is not the Spore standard. The protocol is explained in [`05_dob/README.md`](reports/week01/05_dob/README.md) |
| [`06_lock_script/`](reports/week01/06_lock_script/) | Lock Script | The existing secp256k1 lock. Screenshots show the Cell being created, a spend with the wrong key failing with error `-31`, and a committed spend with the correct key. Explained in [`06_lock_script/README.md`](reports/week01/06_lock_script/README.md) |

`03_cell_data/` is also a small Node project, separate from the Learning Lab. The two TypeScript files in `src/` connect to Devnet, encode the string and send the Cell that contains the data.

## `reports/week02/`

[`weekly_report.md`](reports/week02/weekly_report.md) covers the CCC SDK exercises on Testnet. Exercises 01–03 and 05 run in CCC Playground. Exercises 04 and 06 use local web apps connected to a browser wallet.

| Folder | Exercise | Content |
|---|---|---|
| [`01_ccc_sdk/`](reports/week02/01_ccc_sdk/) | CCC SDK | Reading the tip and header, and converting CKB ↔ shannon |
| [`02_rpc_client/`](reports/week02/02_rpc_client/) | RPC Client | Querying blocks by number and hash, and reading the fee rate |
| [`03_transactions/`](reports/week02/03_transactions/) | Building transactions | Creating a skeleton, adding inputs and the fee, and checking outputs before sending |
| [`04_wallet_integration/`](reports/week02/04_wallet_integration/) | Wallet connection | React app that shows the wallet's address, balance and lock script |
| [`05_cell_query/`](reports/week02/05_cell_query/) | Cell queries | Listing live Cells, reading their details and comparing capacity with the available CKB balance |
| [`06_first_dapp/`](reports/week02/06_first_dapp/) | First dApp | Connecting a wallet, viewing live Cells, and preparing and sending a 100 CKB transaction on Testnet |

The Playground scripts do not send transactions. The transaction sent this week is the 100 CKB transfer from the dApp in exercise 06. The report records its hash, fee, outputs and the check of its `committed` status.

### Run the Testnet dApp

The [`ckb-simple-dapp/`](reports/week02/06_first_dapp/ckb-simple-dapp/) project uses React 18, TypeScript, Vite and `@ckb-ccc/connector-react`. It needs Node.js 20.19+ on the version 20 line or Node.js 22.12+, npm, and a CCC-compatible wallet on Testnet.

```bash
cd reports/week02/06_first_dapp/ckb-simple-dapp
npm ci
npm start
```

Open http://localhost:3010. Connect the wallet, view the live Cells, and enter a recipient and an amount. Choose **Prepare Transaction** to see the inputs, outputs and fee, then **Sign & Send** to confirm in the wallet. The wallet needs Testnet CKB for the transfer and the fee.

Run the checks from the dApp folder:

```bash
npm run typecheck
npm run build
```

Detailed instructions are in the [dApp README](reports/week02/06_first_dapp/ckb-simple-dapp/README.md).

## `reports/week03/`

[`weekly_report.md`](reports/week03/weekly_report.md) describes writing and testing CKB Scripts in Rust. The contract code is in the shared workspace [`02_rust_setup/ckb-rust-script/`](reports/week03/02_rust_setup/ckb-rust-script/). The mocks and debugger screenshots are stored by exercise.

| Folder | Exercise | Content |
|---|---|---|
| [`01_validation_model/`](reports/week03/01_validation_model/) | Validation Model | Reading the week 2 transaction, calculating its fee and counting Lock/Type Script Groups |
| [`02_rust_setup/`](reports/week03/02_rust_setup/) | Rust environment | Checking the toolchain, configuring Clang and building the `hello-world` contract |
| [`03_script_basics/`](reports/week03/03_script_basics/) | Script basics | The `script-basics` contract compares the script args with the data of output Cell 0 |
| [`04_script_debugging/`](reports/week03/04_script_debugging/) | Debugging | Three mocks: correct data, wrong data and empty args |
| [`05_custom_lock_script/`](reports/week03/05_custom_lock_script/) | Custom Lock | The `custom-lock` contract checks the Blake2b-256 hash of the preimage in the witness |
| [`06_type_script_udt/`](reports/week03/06_type_script_udt/) | Type Script and UDT | The `simple-udt` contract checks token totals, burning, invalid data and `u128` overflow |

The workspace has four contracts: `hello-world`, `script-basics`, `custom-lock` and `simple-udt`. The environment recorded in the report uses Rust/Cargo 1.100.0, Clang 18.1.3, CKB Debugger 1.1.1 and the target `riscv64imac-unknown-none-elf`.

### Build the Rust contracts

Requirements: Rust/Cargo, GNU Make and an LLVM/Clang toolchain with a compiler, archiver and objcopy. With the Clang 18 environment from the report:

```bash
cd reports/week03/02_rust_setup/ckb-rust-script
rustup target add riscv64imac-unknown-none-elf
export PATH="/usr/lib/llvm-18/bin:$PATH"
make build CLANG=/usr/bin/clang-18
```

The binaries are created in `build/release/`. Change the Clang and LLVM paths to match your machine.

### Run the mocks with CKB Debugger

The mocks already contain the contract binaries in their Cell dependency data, so they run in CKB Debugger without a new build. From the repository root:

```bash
cd reports/week03
ckb-debugger --tx-file 04_script_debugging/mocks/valid_data.json --script input.0.lock --mode fast
ckb-debugger --tx-file 05_custom_lock_script/mocks/valid_unlock.json --script input.0.lock --mode fast
ckb-debugger --tx-file 06_type_script_udt/mocks/valid_transfer.json --script input.0.type --mode fast
```

The three valid examples return `Run result: 0`. The report lists the exit codes and cycle counts of all 12 accepted and rejected cases.

`custom-lock` is a hash lock exercise and checks only the preimage. `simple-udt` checks only that the total output does not exceed the total input. It allows burning and has no Owner Mode for issuing tokens yet. The debugger command selects one Script Group. The UDT mocks use a dummy lock, so a successful Type Script run does not prove that the whole transaction is valid.

## `reports/week04/`

[`weekly_report.md`](reports/week04/weekly_report.md) covers six exercises on WebAssembly, Type ID, a JavaScript Type Script, cycle optimization and Molecule. The [week 4 README](reports/week04/README.md) explains how to install the dependencies, build from source and run each group of checks.

| Folder | Exercise | Results and evidence |
|---|---|---|
| [`01_webassembly_on_ckb/`](reports/week04/01_webassembly_on_ckb/) | WebAssembly on CKB | Fibonacci from AssemblyScript through WASM and C to RISC-V; five inputs correct. [Execution screenshot](reports/week04/01_webassembly_on_ckb/images/05_execution_result.png) |
| [`02_type_id/`](reports/week04/02_type_id/) | Type ID | Two 200 CKB Cells created, Cell A updated with the same Type ID, and a duplicate output rejected. [Update screenshot](reports/week04/02_type_id/images/04_cell_update.png) |
| [`03_advanced_duktape/`](reports/week04/03_advanced_duktape/) | JavaScript counter | Uses QuickJS through `ckb-js-vm`; 12 tests that `await` the verifier. [Test screenshot](reports/week04/03_advanced_duktape/images/06_final_verification.png) |
| [`04_performant_wasm/`](reports/week04/04_performant_wasm/) | Compiler optimization | The same sum-of-squares function, 112,231 → 112,119 cycles, a 0.10% reduction. [Comparison screenshot](reports/week04/04_performant_wasm/images/06_performance_comparison.png) |
| [`05_cycle_optimization/`](reports/week04/05_cycle_optimization/) | Algorithm optimization | Loop → sum formula; 556,411 → 870 cycles, a 99.84% reduction. [Comparison screenshot](reports/week04/05_cycle_optimization/images/06_final_comparison.png) |
| [`06_molecule_serialization/`](reports/week04/06_molecule_serialization/) | Molecule | A four-field profile, 46 bytes, ten validation cases and Devnet readback. [Verification screenshot](reports/week04/06_molecule_serialization/images/06_onchain_verification.png) |

The `images/` folders hold the evidence. Git ignores the `build/` and `dist/` artifacts and the `node_modules/` dependencies. The [`build-wasm.sh`](reports/week04/build-wasm.sh) script recreates the WASM, generated C, runtime header and RISC-V ELF for exercises 01 and 04. Exercise 05 has its own `build-riscv.sh`. The build needs WABT 1.0.34, a native GCC and the Docker toolchain described in the week 4 README. The counter tests need pnpm and `ckb-debugger`.

The cycle counts cover the whole test harness with fixed inputs, not the cost of a full transaction. The counter uses mocks with an always-success lock. The Type ID and Molecule transactions belong to the existing local Devnet. Their status in the report is based on saved screenshots, and a new Devnet will not contain those transaction hashes. The Molecule validator runs on the client side and is not enforced by an on-chain Type Script.

## `reports/week05/`

[`weekly_report_05.md`](reports/week05/weekly_report_05.md) covers the exercises about assets on CKB, run on OffCKB Devnet. Each exercise keeps its screenshots in its own `images/` folder.

| Folder | Exercise | Content |
|---|---|---|
| [`01_advanced_sudt/`](reports/week05/01_advanced_sudt/) | Advanced sUDT | Minting, transferring and checking the total supply of CKBA |
| [`02_xudt_token/`](reports/week05/02_xudt_token/) | xUDT token | Minting, transferring and burning CKBE |
| [`03_spore_protocol/`](reports/week05/03_spore_protocol/) | Spore Protocol | Creating a Cluster, minting, transferring and melting |
| [`04_nervos_dao/`](reports/week05/04_nervos_dao/) | Nervos DAO | Depositing CKB, withdrawing in two phases and receiving compensation |
| [`05_asset_management_dapp/`](reports/week05/05_asset_management_dapp/) | Asset management dApp | React and CCC app for the assets above |

The [dApp README](reports/week05/05_asset_management_dapp/README.md) explains how to run it.

## `reports/week06/`

[`weekly_report_06.md`](reports/week06/weekly_report_06.md) covers the Fiber Network exercises. The test network has three nodes: Alice pays, Bob forwards and Charlie receives.

| Folder | Exercise | Content |
|---|---|---|
| [`01_fiber_topology/`](reports/week06/01_fiber_topology/) | Fiber network | Payment channels and a payment through Bob |
| [`02_payment_service/`](reports/week06/02_payment_service/) | Payment service | Creating invoices, paying them and validating data |
| [`03_liquidity_fees/`](reports/week06/03_liquidity_fees/) | Liquidity and fees | Adding liquidity and calculating the forwarding fee |
| [`04_payment_reliability/`](reports/week06/04_payment_reliability/) | Reliability | Retries, pending payments and duplicate payments |
| [`05_order_payment/`](reports/week06/05_order_payment/) | Orders | Orders are confirmed only by the merchant's node |
| [`06_fiber_checkout/`](reports/week06/06_fiber_checkout/) | Checkout page | Payment in the browser with a QR code |

Check TypeScript and run the unit tests, without a Fiber node:

```bash
cd reports/week06
npm ci
npm run typecheck
npm test
```

## `reports/week07/`

[`weekly_report.md`](reports/week07/weekly_report.md) describes Fiber API Pay, a gateway that sells single API requests for CKB on Devnet. An unpaid request receives HTTP 402 and a Fiber invoice. The gateway returns the result only after the merchant's node confirms the payment.

The three nodes are the ones from week 6, renamed Toan1, Toan2 and Toan3. The four parts share one codebase, and the screenshots are in [`images/`](reports/week07/images/).

| Screenshots | Part | Content |
|---|---|---|
| [`01_gateway_payment_required/`](reports/week07/images/01_gateway_payment_required/) | Gateway and HTTP 402 | Network status and an invoice for an unpaid request |
| [`02_fiber_micropayment/`](reports/week07/images/02_fiber_micropayment/) | Micropayment | 0.03 CKB from Toan1 through Toan2 to Toan3 |
| [`03_security_reliability/`](reports/week07/images/03_security_reliability/) | Security and reliability | Replay protection, duplicate requests and recovery |
| [`04_fiber_api_pay/`](reports/week07/images/04_fiber_api_pay/) | Complete app | Dashboard and API playground |

It needs the running Fiber Devnet `week06-clean` and the `reports/week06` folder, because week 7 reuses the week 6 payment code.

```bash
cd reports/week07
npm ci
npm run network:health
npm run build
npm start
```

Open http://127.0.0.1:3070. The [week 7 README](reports/week07/README.md) explains how to start the Devnet and lists the demo and test commands.

The integration tests use a simulated Fiber node, while `npm run test:devnet` sends real payments on Devnet. The app has no login, TLS or refunds, so run it only on a local machine.
