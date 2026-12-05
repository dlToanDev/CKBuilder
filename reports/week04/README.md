# CKBuilder — Tuần 04

Thực hành WebAssembly, Type ID, JavaScript Type Script, tối ưu cycles và Molecule.
[Báo cáo tuần 4](./weekly_report.md) trình bày kết quả, transaction hash và ảnh minh chứng.
[README tổng](../../README.md) giới thiệu các tuần còn lại của project.

## Nội dung và bằng chứng

| Bài | Source và kiểm thử | Ảnh kết quả |
|---|---|---|
| [01 — WebAssembly on CKB](./01_webassembly_on_ckb/) | AssemblyScript Fibonacci → WASM → C → RISC-V; năm input | [Thực thi CKB-VM](./01_webassembly_on_ckb/images/05_execution_result.png) |
| [02 — Type ID](./02_type_id/) | Tạo hai Cell, cập nhật Cell A và kiểm tra trùng Type ID | [Cập nhật Cell](./02_type_id/images/04_cell_update.png), [từ chối trùng](./02_type_id/images/05_duplicate_validation.png) |
| [03 — Advanced JavaScript](./03_advanced_duktape/) | Counter Type Script bằng QuickJS; 12 test có `await` verifier | [Kết quả kiểm thử](./03_advanced_duktape/images/06_final_verification.png) |
| [04 — Performant WASM](./04_performant_wasm/) | So sánh AssemblyScript optimization level 0 và 3 | [So sánh hiệu năng](./04_performant_wasm/images/06_performance_comparison.png) |
| [05 — Cycle Optimization](./05_cycle_optimization/) | So sánh vòng lặp với công thức tổng 1 đến n | [So sánh cycles](./05_cycle_optimization/images/06_final_comparison.png) |
| [06 — Molecule Serialization](./06_molecule_serialization/) | Encode, decode, mười validation case và lưu profile vào Cell | [Devnet readback](./06_molecule_serialization/images/06_onchain_verification.png) |

Mỗi bài lưu ảnh trong `images/`. Các thư mục `build/`, `dist/` và `node_modules/`
được Git bỏ qua; cần tạo lại khi clone repo. Các lockfile được giữ trong project.

## Môi trường

Môi trường trong báo cáo: Ubuntu 24.04.5 LTS, Node.js 22.23.2, npm 10.9.8,
pnpm 11.5.1, CKB Debugger 1.1.1, AssemblyScript 0.27.31 và WABT 1.0.34.
Type ID và Molecule dùng `@ckb-ccc/core` 1.24.0 theo lockfile.

Build WASM/RISC-V cần Docker với image
`nervos/ckb-riscv-gnu-toolchain:gnu-focal-20230214`, GCC native và các công cụ WABT
`wasm2c`, `wasm-validate`. Script dùng layout của gói Ubuntu `wabt`:
header tại `/usr/include/` và runtime source tại `/usr/share/wabt/wasm2c/`.
Cài `wabt` và `build-essential` nếu máy chưa có, cấu hình quyền truy cập Docker,
và đặt `ckb-debugger` trên `PATH`.

Các block lệnh dưới đây bắt đầu từ **thư mục gốc repo**. Mỗi block chạy trong
subshell nên không làm thay đổi thư mục của terminal cho block tiếp theo.

## 01 — Build và kiểm tra Fibonacci

```bash
(
  cd reports/week04/01_webassembly_on_ckb
  npm ci
)
bash reports/week04/build-wasm.sh fibonacci
(
  cd reports/week04/01_webassembly_on_ckb
  ckb-debugger --bin build/fib_riscv64 --mode fast
  ckb-debugger --bin build/fib_riscv64 --mode full
)
```

[`build-wasm.sh`](./build-wasm.sh) tạo WASM, C, header runtime và RISC-V ELF từ
source, rồi chạy native C và năm kiểm tra Node.js cho Fibonacci. Script bỏ các
khai báo thread-local trong bản sao header WABT cho runtime CKB freestanding.
CKB-VM thực thi binary RISC-V; WASM là artifact trung gian.

## 02 — Type ID và kiểm tra signer offline

```bash
(
  cd reports/week04/02_type_id
  npm ci
  node --import tsx src/type-id.ts
  node --import tsx --experimental-test-isolation=none --test src/devnet.test.ts
)
```

Helper kiểm tra Type ID có tính xác định. Bốn test signer dùng dữ liệu và khóa
dummy, không cần RPC. Tùy chọn isolation giúp hiển thị từng test trong môi trường
đã dùng để kiểm chứng.

## 03 — Counter bằng QuickJS

```bash
(
  cd reports/week04/03_advanced_duktape/counter-lab
  pnpm install --frozen-lockfile
  pnpm build
  pnpm --filter counter-lab-tests test --runInBand --silent --verbose
)
```

Tên thư mục giữ theo bài học Duktape, nhưng implementation dùng `ckb-js-vm`
dựa trên QuickJS. `pnpm-workspace.yaml` có `allowBuilds.esbuild: true`.
Build tạo bytecode tại `packages/on-chain-script/dist/index.bc`.
Mỗi test chờ helper, và helper chờ `verifySuccess` hoặc `verifyFailure`.
Các mock dùng always-success lock; kết quả chưa chứng minh authorization bằng
lock production hay định danh duy nhất như Type ID.

## 04 — So sánh compiler optimization

```bash
(
  cd reports/week04/04_performant_wasm
  npm ci
)
bash reports/week04/build-wasm.sh baseline
bash reports/week04/build-wasm.sh optimized
(
  set -euo pipefail
  cd reports/week04/04_performant_wasm
  node tests/verify-wasm.cjs
  ckb-debugger --bin build/baseline/benchmark_riscv64 --mode fast 2>&1 | tee build/baseline/execution.log
  ckb-debugger --bin build/optimized/benchmark_riscv64 --mode fast 2>&1 | tee build/optimized/execution.log
  node tests/compare-performance.cjs
)
```

AssemblyScript dùng level 0 và 3, shrink level 0 và stub runtime; cả hai bản
RISC-V dùng GCC `-O2`. Runtime hỗ trợ zero-page memory và table tối đa một phần tử
cần cho bài này. Script so sánh đọc log vừa tạo và kích thước binary hiện tại.

## 05 — So sánh thuật toán

```bash
(
  set -euo pipefail
  cd reports/week04/05_cycle_optimization
  bash build-riscv.sh baseline
  bash build-riscv.sh optimized
  ckb-debugger --bin build/baseline/sum_riscv64 --mode fast 2>&1 | tee build/baseline/execution.log
  ckb-debugger --bin build/optimized/sum_riscv64 --mode fast 2>&1 | tee build/optimized/execution.log
  node tests/compare-cycles.cjs
)
```

Hai bản dùng `-O2 -fno-lto` và cùng harness sáu input. Kết quả đã ghi nhận là
556.411 → 870 cycles, giảm 99,84%; tỷ lệ này áp dụng cho harness và các input
trong bài, không phải tốc độ wall-clock hay chi phí của cả giao dịch.

## 06 — Molecule serialization

```bash
(
  cd reports/week04/06_molecule_serialization
  npm ci
  node --import tsx src/serialize.ts
  node --import tsx src/deserialize.ts
  node --import tsx tests/validation.test.ts
)
```

Serialization tạo `build/profile.bin` và `build/profile.hex` trước bước decode.
Profile mẫu dài 46 byte, có bốn field và mười validation case. Validator chạy
phía client; Cell đã lưu chưa có Type Script bắt buộc tuân theo schema.

## Dữ liệu Devnet và phạm vi kiểm chứng

Các transaction trong [bản ghi Type ID](./02_type_id/data/type-id-cells.json),
[bản ghi cập nhật](./02_type_id/data/type-id-update.json) và
[bản ghi profile](./06_molecule_serialization/data/profile-cell.json) thuộc Devnet
local cũ tại `http://127.0.0.1:8114`. Một chain mới không có các hash này.
Ảnh lưu trạng thái `committed` tại thời điểm thực hành; báo cáo không khẳng định
đã truy vấn lại trạng thái hiện tại. Có thể dùng RPC `get_transaction` và
`get_live_cell` để đối chiếu trên đúng chain.

Script gửi giao dịch cần tài khoản Devnet có CKB qua biến `CKB_PRIVATE_KEY`.
Type ID có `create-cells.ts` và `update-cell.ts`; Molecule có `onchain.ts` gửi
giao dịch khi chưa có record. `duplicate-validation.ts` ký và gọi
`estimate_cycles` nhưng không broadcast. `inspect-cells.ts` kiểm tra hai Cell
nguyên bản còn live nên chỉ phù hợp trước khi Cell A được cập nhật.

Toàn bộ chương trình counter và benchmark được kiểm tra local. Tuần 4 không có
contract mới triển khai lên Testnet hoặc Mainnet.
