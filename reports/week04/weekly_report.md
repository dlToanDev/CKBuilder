# CKBuilder — Week 04 Technical Report

| Field | Details |
|---|---|
| Participant | Hoang Anh Toan |
| Programme | Community Keeps Building — Builder Track |
| Reporting period | 27 November–4 December 2026 |
| Environment | Ubuntu 24.04.5 LTS · OffCKB Local Devnet · CKB Debugger |

## 1. Overview

After working with Rust scripts in Week 03, I spent this week exploring WebAssembly, JavaScript validation and structured Cell data. I also wanted to understand how changes to a program affect its execution cost on CKB-VM.

The Type ID and Molecule exercises used my existing local Devnet. The remaining exercises ran locally through Node.js or CKB Debugger. I kept the same inputs and expected outputs when comparing the two versions of each benchmark.

| Exercise | Work completed |
|---|---|
| [01 — WebAssembly on CKB](./01_webassembly_on_ckb/) | Compile and execute a Fibonacci function on CKB-VM |
| [02 — Type ID](./02_type_id/) | Create and update Cells, then test duplicate rejection |
| [03 — Advanced JavaScript](./03_advanced_duktape/) | Build and test a counter Type Script using QuickJS |
| [04 — Performant WASM](./04_performant_wasm/) | Compare AssemblyScript optimization levels |
| [05 — Cycle Optimization](./05_cycle_optimization/) | Compare iterative and constant-time summation |
| [06 — Molecule Serialization](./06_molecule_serialization/) | Encode, validate and store structured data on Devnet |

Evidence links are relative to this report. Each lesson stores its screenshots in `images/`; selected results are displayed below. The [Week 04 README](./README.md) provides build and verification commands from a clean checkout.

## 2. Development Environment

| Tool | Version or configuration |
|---|---|
| Node.js / npm | v22.23.2 / 10.9.8 |
| pnpm | 11.5.1 |
| OffCKB / CKB Debugger | 0.4.13 / 1.1.1 |
| AssemblyScript | 0.27.31 |
| WABT (`wasm2c`) | 1.0.34 |
| CCC SDK (Type ID and Molecule) | `@ckb-ccc/core` 1.24.0 |
| RISC-V GCC | 12.2.0 |
| Docker toolchain | `nervos/ckb-riscv-gnu-toolchain:gnu-focal-20230214` |
| RISC-V target | `rv64imac`, `lp64`, statically linked |
| Devnet RPC | `http://127.0.0.1:8114` (`ckb_dev`) |

For the Devnet exercises, I retrieved the Secp256k1 and DAO script configuration from the local genesis block. The custom signer uses the standard Secp256k1 lock only, which avoids requests for an ACP configuration unavailable in this setup.

## 3. WebAssembly on CKB

I wrote an iterative Fibonacci function in AssemblyScript and compiled it to WASM. After checking the function in Node.js, I used `wasm2c` to generate C code and the Docker toolchain to build a RISC-V executable.

```text
AssemblyScript → WebAssembly → C → RISC-V ELF → CKB-VM
```

| Input | Expected and recorded WASM result |
|---|---|
| 0 | 0 |
| 1 | 1 |
| 5 | 5 |
| 10 | 55 |
| 20 | 6765 |

The C test harness checks the same five inputs. The native C check and CKB-VM execution returned `0`.

| Measurement | Recorded result |
|---|---|
| WASM size | 78 bytes |
| RISC-V executable size | 2,256 bytes |
| Debugger `fast` mode | 1,260 cycles |
| Debugger `full` mode, final actual run | 1,112 cycles |

I recorded different cycle counts for the two debugger modes, so I keep the mode explicit when reporting each measurement. CKB-VM runs the RISC-V executable, not the WASM file directly. The runtime supplies initialization, trap handling and the CKB exit syscall; it is not a full WASM runtime.

With the generated artifacts present, run from `01_webassembly_on_ckb/`:

```bash
node src/test-wasm.cjs
ckb-debugger --bin build/fib_riscv64 --mode full
```

**Evidence:** [AssemblyScript source](./01_webassembly_on_ckb/src/fib.ts) · [C test harness](./01_webassembly_on_ckb/src/main.c) · [All screenshots](./01_webassembly_on_ckb/images/)

![CKB-VM Fibonacci execution results](./01_webassembly_on_ckb/images/05_execution_result.png)

## 4. Type ID: Cell Creation and Updates

I first checked deterministic Type ID generation using `ccc.hashTypeId(firstInput, outputIndex)`. I then created two Devnet Cells, each with 200 CKB and a different Type ID. Their initial data was `CKBuilder Cell A v1` and `CKBuilder Cell B v1`.

Creation transaction: `0x216ee49c7ec60fe16eac297b92c2e981e21b1ac995808b5a2c8cf694cdc51210`

| Cell | Output index | Type ID |
|---|---|---|
| A | 0 | `0x518286c4b9d2493edf4b44ba5f8148c9144eaa1a32f4816739440fddb4440b0e` |
| B | 1 | `0x9e19ae76bb416c024a86487b18e0e56fd1fd5b0ff5a87f05bcff6c0846633e18` |

### Updating Cell A

Update transaction: `0x0bed617dba2fc438f447db8f5469071592aefafae9ceb72e0afd565b18572c44`

| Property | Before | After |
|---|---|---|
| Outpoint | Creation transaction, output 0 | Update transaction, output 0 |
| Data | `CKBuilder Cell A v1` | `CKBuilder Cell A v2` |
| Type ID and Type Script hash | Original values | Preserved |
| Lock and capacity | Original lock, 200 CKB | Preserved |
| Cell B | Live | Live, unchanged |

The saved update screenshot records `committed`. The old outpoint returned `unknown` from `get_live_cell`, while the replacement was `live`. The update transaction's input reference is the evidence that the original Cell was consumed; an `unknown` response alone would not prove this.

### Duplicate validation

I used `estimate_cycles` to check two signed transaction variants without broadcasting either one.

| Case | Result |
|---|---|
| Preserve Cell A and create another Cell with a fresh Type ID | Accepted; 3,637,755 cycles |
| Create two outputs using Cell A's existing Type ID | Rejected; Type ID error `-2` (RPC error `-302`) |

Both Cells remained live after the tests. No transactions were broadcast during duplicate validation. What I found useful here was that an application can retain the same Type ID even when its Cell outpoint changes.

**Evidence:** [Type ID source](./02_type_id/src/type-id.ts) · [Creation script](./02_type_id/src/create-cells.ts) · [All screenshots](./02_type_id/images/)

![Cell A update and preserved Type ID](./02_type_id/images/04_cell_update.png)

![Type ID duplicate rejection without broadcasting](./02_type_id/images/05_duplicate_validation.png)

## 5. Advanced JavaScript: Counter Type Script

I retained the lesson's `03_advanced_duktape/` directory name but used the CKB-JS-VM template with QuickJS instead of Duktape. The counter stores an eight-byte unsigned integer in little-endian format.

The script reads the current group through `SOURCE_GROUP_INPUT` and `SOURCE_GROUP_OUTPUT`. A new counter must start at zero; an update must have one input and one output, with the new value exactly one greater than the old value.

| Test case | Expected exit code |
|---|---|
| Initialization: no counter input → 0 | 0 |
| Increment: 10 → 11 | 0 |
| Increment: 11 → 12 | 0 |
| Invalid increment: 10 → 15 | 12 |
| Decrement: 10 → 9 | 12 |
| Unchanged value: 10 → 10 | 12 |
| Invalid output / input data length (two cases) | 11 |
| Invalid initialization: no input → 5 | 13 |
| Cell destruction | 10 |
| Duplicate outputs in the group | 10 |
| Overflow: maximum `u64` → 0 | 14 |

I updated the test helper to await the asynchronous verifier methods and made every Jest case await the helper. After rebuilding the bytecode, all **12 tests passed**. Multiple group inputs and unexpected syscall failures (code `15`) still need additional coverage.

The tests use mock transactions with an always-success lock, not a production authorization setup. The counter does not enforce a globally unique identity, and no contract was deployed to Devnet or Testnet in this exercise.

I encountered an esbuild installation issue with pnpm 11. Moving its build approval to `allowBuilds.esbuild: true` in `pnpm-workspace.yaml` and refreshing the stale local launcher allowed the project to build.

```bash
# From 03_advanced_duktape/counter-lab/
pnpm install --frozen-lockfile
pnpm build
pnpm --filter counter-lab-tests test --runInBand --silent --verbose
```

**Evidence:** [Counter source](./03_advanced_duktape/counter-lab/packages/on-chain-script/src/index.ts) · [Test source](./03_advanced_duktape/counter-lab/packages/on-chain-script-tests/src/index.test.ts) · [All screenshots](./03_advanced_duktape/images/)

![Captured counter test results](./03_advanced_duktape/images/06_final_verification.png)

## 6. Performant WebAssembly

I compared two builds of a sum-of-squares function using AssemblyScript optimization levels 0 and 3, with shrink level 0 in both cases. Both variants were converted to C and compiled with RISC-V GCC at `-O2`.

The baseline initially failed to link because the runtime from Lesson 01 did not implement the required memory and function-table allocation and release functions. I extended the runtime for this example to support zero-page memory and a fixed table of at most one element. The optimized WASM removed the unused function table. This runtime is specific to the benchmark.

Both WASM variants passed all five inputs (`0`, `10`, `100`, `1000`, `10000`). The result for `10000` was `2570853208` because the calculation uses unsigned 32-bit arithmetic with wraparound.

| Metric | Baseline | Optimized | Reduction |
|---|---|---|---|
| WASM size | 113 B | 89 B | 21.24% |
| RISC-V executable size | 2,984 B | 2,648 B | 11.26% |
| Execution cycles | 112,231 | 112,119 | 0.10% |
| Return code | 0 | 0 | — |

The optimized build saved 112 cycles. I had expected the smaller binary to make a larger difference, but the recorded cycle counts were nearly identical. Both measurements cover the entire five-case harness, including module initialization and cleanup. They do not isolate the cost of one function call.

```bash
# From 04_performant_wasm/, with artifacts and logs present
node tests/verify-wasm.cjs
node tests/compare-performance.cjs
```

**Evidence:** [Benchmark source](./04_performant_wasm/src/benchmark.ts) · [Runtime](./04_performant_wasm/src/ckb_runtime.c) · [Build script](./04_performant_wasm/build-riscv.sh) · [All screenshots](./04_performant_wasm/images/)

![WASM compiler optimization comparison](./04_performant_wasm/images/06_performance_comparison.png)

## 7. Cycle Optimization

For the second benchmark, I changed the algorithm instead of the compiler settings. The baseline sums integers from 1 to `n` using a loop. The optimized version widens `n` to `uint64_t` and uses `n * (n + 1) / 2`. Both versions use `-O2`, `-fno-lto` and the same C test harness.

| Input | Expected result |
|---|---|
| 0 | 0 |
| 10 | 55 |
| 100 | 5,050 |
| 1,000 | 500,500 |
| 10,000 | 50,005,000 |
| 100,000 | 5,000,050,000 |

Both executables returned `0` after checking all six cases.

| Metric | Baseline | Optimized | Reduction |
|---|---|---|---|
| Complexity | `O(n)` | `O(1)` | — |
| RISC-V size | 1,760 B | 1,752 B | 0.45% |
| Execution cycles | 556,411 | 870 | 99.84% |

Removing the loop saved 555,541 cycles, giving a baseline-to-optimized cycle ratio of approximately 639.55×. This was a much larger improvement than changing the compiler optimization level in Lesson 04, although the two lessons use different workloads. The ratio is not a wall-clock speed measurement or a measurement of a full transaction. The maximum `uint32_t` input has not been tested.

```bash
# From 05_cycle_optimization/, with artifacts and logs present
node tests/compare-cycles.cjs
```

**Evidence:** [Baseline](./05_cycle_optimization/src/baseline.c) · [Optimized source](./05_cycle_optimization/src/optimized.c) · [Shared harness](./05_cycle_optimization/src/main.c) · [All screenshots](./05_cycle_optimization/images/)

![Iterative and constant-time summation comparison](./05_cycle_optimization/images/06_final_comparison.png)

## 8. Molecule Serialization

I defined a `BuilderProfile` table in a `.mol` file and implemented the corresponding TypeScript codec manually using CCC's `mol.table` API.

| Field | Encoding | Value | Offset |
|---|---|---|---|
| `id` | Uint32 LE | 1 | 20 |
| `score` | Uint64 LE | 100 | 24 |
| `name` | Byte vector | CKBuilder | 32 |
| `active` | Byte | 1 | 45 |

The encoded profile occupies 46 bytes: a 20-byte header, a four-byte ID, an eight-byte score, a 13-byte name vector and a one-byte active flag.

```text
0x2e0000001400000018000000200000002d00000001000000640000000000000009000000434b4275696c64657201
```

Decoding and re-encoding produced identical bytes. I also added a strict client-side validator to check the table size, offsets, vector length and allowed `active` values.

| Validation group | Result |
|---|---|
| Valid sample, empty name and UTF-8 name | 3/3 passed |
| Empty or truncated data, incorrect size/offset/length, trailing bytes | 6/6 passed |
| Invalid `active` value (`2`) | 1/1 passed |

### Devnet storage and readback

Transaction hash: `0xb4b26b07cb063d906c6a08d4db8a9417de36450ed4c006c6236c5c078e459ade`

| Verification | Recorded result |
|---|---|
| Transaction status | `committed` |
| Output index / Cell status | 0 / `live` |
| Capacity / data size | 200 CKB / 46 bytes |
| Binary equality | PASS |
| Decoded fields | 4/4 PASS |
| Round-trip verification | PASS |

The Cell stores the same bytes as the local binary and uses the standard account lock. It has no custom Type Script enforcing the profile schema. The validation rules therefore apply in the client, not at the blockchain consensus level.

```bash
# From 06_molecule_serialization/
npx tsx src/serialize.ts
npx tsx src/deserialize.ts
npx tsx tests/validation.test.ts
```

**Evidence:** [Schema](./06_molecule_serialization/schemas/builder_profile.mol) · [Codec](./06_molecule_serialization/src/schema.ts) · [Validation tests](./06_molecule_serialization/tests/validation.test.ts) · [Devnet storage client](./06_molecule_serialization/src/onchain.ts) · [All screenshots](./06_molecule_serialization/images/)

![Captured Molecule Devnet storage and readback](./06_molecule_serialization/images/06_onchain_verification.png)

## 9. Summary and Next Steps

I completed the practical exercises for all six topics. The Type ID exercise clarified how identity can survive a Cell update. The runtime linker errors in Lesson 04 helped me understand which parts of a WASM module still need support after conversion to C. The two benchmarks also showed why binary size and execution cycles should be measured separately.

My next improvements are to cover multiple counter inputs and syscall failures, add integer boundary cases, and enforce the Molecule schema in a Type Script. The [README](./README.md) now documents dependency setup, builds from source, and verification commands.

All recorded on-chain transactions belong to the local Devnet. Blockchain results above describe the captured transaction states; I did not reconfirm them through a live Devnet query during this review. No new contract was deployed to Testnet or Mainnet during these exercises.

### Plan for Week 05

| Lesson | Topic |
|---|---|
| 01 | Advanced sUDT |
| 02 | xUDT Token Development |
| 03 | Spore Protocol |
| 04 | Spore Ownership & Transfer |
| 05 | Nervos DAO |
| 06 | CKB Asset Management dApp |

I would appreciate feedback on the counter test coverage and the methodology used for the performance comparisons.
