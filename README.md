# CKBuilder

Bài làm tuần 1–4 của Community Keeps Building, Builder Track. Repo gồm ứng dụng luyện tập Cell Model trên Devnet local, bài tập CCC SDK và dApp trên Testnet, hợp đồng JavaScript và Rust, thực hành WebAssembly và Molecule, cùng báo cáo và ảnh bằng chứng cho từng tuần.

Tuần 1 dùng **OffCKB Devnet** tại máy local. Tuần 2 dùng **CKB Testnet** và CCC Playground. Tuần 3 đọc lại giao dịch Testnet của tuần 2, còn các bài chạy hợp đồng dùng **CKB Debugger với mock transaction local**. Tuần 4 dùng **Devnet local** cho Type ID và Molecule, **Node.js/CKB Debugger** cho WASM, counter và benchmark. Các bài tập không dùng Mainnet.

## Báo cáo theo tuần

| Tuần | Nội dung | Báo cáo |
|---|---|---|
| 01 | Môi trường, chuyển CKB, Cell Data, token CKBT, đối tượng số TYPE_ID và Lock Script | [Báo cáo tuần 1](reports/week01/weekly_report.md) |
| 02 | CCC SDK, RPC, dựng giao dịch, kết nối ví, truy vấn Cell và dApp chuyển CKB | [Báo cáo tuần 2](reports/week02/weekly_report.md) |
| 03 | Validation Model, Rust, CKB Debugger, hash lock và Type Script kiểm tra token | [Báo cáo tuần 3](reports/week03/weekly_report.md) |
| 04 | WebAssembly, Type ID, counter QuickJS, tối ưu cycles và Molecule serialization | [Báo cáo tuần 4](reports/week04/weekly_report.md) |

## Bố cục

```text
CKBuilder/
├── ckb-learning-lab/     Ứng dụng web: chuyển CKB, token, DOB, Lock Script
├── hello-world/          Hợp đồng JavaScript mẫu, in "Hello, World!"
├── reports/
│   ├── week01/           Cell Model và thực hành trên OffCKB Devnet
│   ├── week02/           CCC SDK, ứng dụng ví và dApp Testnet
│   ├── week03/           Workspace Rust, mock transaction và kết quả debugger
│   └── week04/           WASM, Type ID, QuickJS counter, benchmark và Molecule
├── quickstart/          Ảnh các bước khởi tạo ban đầu
└── README.md             File này
```

Các lệnh bên dưới bắt đầu từ thư mục gốc repo, trừ khi có ghi chú khác. Mỗi project có bộ dependency và lệnh chạy riêng.

## `ckb-learning-lab/`

Giao diện tại http://localhost:2507. Backend là Express và TypeScript. Trình duyệt dùng HTML, CSS và JavaScript thuần. Thư viện `@ckb-ccc/core` dựng và ký giao dịch.

| File | Việc nó làm |
|---|---|
| `src/server.ts` | Mở server ở `127.0.0.1:2507`, phục vụ trang web và các API |
| `src/ckb/client.ts` | Kết nối RPC Devnet |
| `src/ckb/signer.ts` | Ký bằng khóa Account #0 nằm ngoài repo |
| `src/ckb/token.ts` | Dựng giao dịch sUDT |
| `src/ckb/dob.ts` | Dựng Cell đối tượng số dùng TYPE_ID |
| `src/ckb/lock-script.ts` | Đọc lock secp256k1 và dựng giao dịch tạo hoặc chi Cell |
| `src/modules/` | Quy tắc từng bài: lưu lịch sử, chống gửi trùng |
| `src/routes/` | Đường dẫn HTTP cho DOB và Lock Script |
| `public/index.html` | Các tab của trang |
| `public/app.js` | Tab token, ví và kết nối Devnet |
| `public/dob.js` | Tab Digital Object |
| `public/lock-script.js` | Tab Lock Script |
| `public/style.css` | Bố cục trang, mỗi bước một hàng |
| `tests/` | Kiểm tra offline, không gửi giao dịch |

Chi tiết lệnh chạy và giới hạn của từng module nằm trong [`ckb-learning-lab/README.md`](ckb-learning-lab/README.md).

Cần Node.js 22+, npm, OffCKB và Devnet đã được khởi tạo. Learning Lab đọc khóa Account #0 từ `~/.config/offckb/devnet-account-0.key` ở backend.

Bật Devnet nếu node chưa chạy:

```bash
offckb node --daemon
```

Chạy ứng dụng trong terminal khác:

```bash
cd ckb-learning-lab
npm ci
npm run dev
```

RPC của node là http://127.0.0.1:8114. Ứng dụng chỉ lắng nghe trên máy local.

Kiểm tra TypeScript và chạy các bài kiểm tra offline từ `ckb-learning-lab/`:

```bash
npm run typecheck
npm run test:unit
```

## `hello-world/`

Project hợp đồng tạo bằng `offckb create`. File hợp đồng là `contracts/hello-world/src/index.ts`. Nó nạp script, ghi log `Hello, World!`, rồi trả về `0`.

| File | Việc nó làm |
|---|---|
| `contracts/hello-world/src/index.ts` | Mã hợp đồng |
| `scripts/build-contract.js` | Đóng gói TypeScript rồi biên dịch ra bytecode |
| `dist/hello-world.bc` | Bytecode sau khi build. Thư mục này chỉ có sau `npm run build` |
| `tests/hello-world.mock.test.ts` | Chạy hợp đồng bằng debugger WebAssembly, không cần node |
| `tests/hello-world.devnet.test.ts` | Gửi giao dịch lên Devnet sau khi deploy |

```bash
cd hello-world
npm install
npm run build
npx jest tests/hello-world.mock.test.ts
```

Build cần lệnh `ckb-debugger` có trên `PATH`.

## `reports/week01/`

[`weekly_report.md`](reports/week01/weekly_report.md) là báo cáo tuần. Các thư mục con chứa ảnh chụp màn hình, mã nguồn hoặc ghi chú cho từng bài. Hash và số block được ghi trong báo cáo cùng bằng chứng tương ứng.

| Thư mục | Bài | Ảnh chính |
|---|---|---|
| [`01_environment/`](reports/week01/01_environment/) | Cài môi trường | Phiên bản Ubuntu, Node, npm, Git, OffCKB, node Devnet và danh sách account |
| [`02_ckb_transfer/`](reports/week01/02_ckb_transfer/) | Chuyển 100 CKB | Số dư trước và sau, giao dịch committed ở block 87 |
| [`03_cell_data/`](reports/week01/03_cell_data/) | Ghi dữ liệu vào Cell | Script `src/store-data.ts` và `src/send-transaction.ts`, ảnh mã hóa `Hello CKB!` và giao dịch committed ở block 799 |
| [`04_fungible_token/`](reports/week01/04_fungible_token/) | Token CKBT | Tạo 1000 CKBT, số dư 980, hai lần chuyển 10 CKBT và một lần chuyển 15 CKBT đã committed |
| [`05_dob/`](reports/week01/05_dob/) | Đối tượng số | Tạo và chuyển Cell TYPE_ID. Không phải chuẩn Spore. Giải thích giao thức nằm trong [`05_dob/README.md`](reports/week01/05_dob/README.md) |
| [`06_lock_script/`](reports/week01/06_lock_script/) | Lock Script | Lock secp256k1 có sẵn. Ảnh tạo Cell, chi tiêu sai khóa bị lỗi `-31`, và chi tiêu đúng khóa đã committed. Giải thích nằm trong [`06_lock_script/README.md`](reports/week01/06_lock_script/README.md) |

`03_cell_data/` còn là một project Node nhỏ, tách khỏi Learning Lab. Hai file TypeScript trong `src/` dùng để nối Devnet, mã hóa chuỗi và gửi Cell chứa dữ liệu.

## `reports/week02/`

[`weekly_report.md`](reports/week02/weekly_report.md) ghi lại các bài thực hành CCC SDK trên Testnet. Bài 01–03 và 05 chạy trong CCC Playground; bài 04 và 06 dùng ứng dụng web local kết nối ví trình duyệt.

| Thư mục | Bài | Nội dung |
|---|---|---|
| [`01_ccc_sdk/`](reports/week02/01_ccc_sdk/) | CCC SDK | Đọc tip, header và chuyển đổi CKB ↔ shannon |
| [`02_rpc_client/`](reports/week02/02_rpc_client/) | RPC Client | Truy vấn block theo số và hash, đọc fee rate |
| [`03_transactions/`](reports/week02/03_transactions/) | Dựng giao dịch | Tạo skeleton, bổ sung input và phí, kiểm tra output trước khi gửi |
| [`04_wallet_integration/`](reports/week02/04_wallet_integration/) | Kết nối ví | Ứng dụng React hiển thị địa chỉ, số dư và lock script của ví |
| [`05_cell_query/`](reports/week02/05_cell_query/) | Truy vấn Cell | Liệt kê live Cell, đọc chi tiết và đối chiếu capacity với số dư CKB có thể dùng |
| [`06_first_dapp/`](reports/week02/06_first_dapp/) | dApp đầu tiên | Kết nối ví, xem live Cell, chuẩn bị và gửi giao dịch 100 CKB trên Testnet |

Các script Playground không gửi giao dịch. Giao dịch được gửi trong tuần là lần chuyển 100 CKB từ dApp ở bài 06; báo cáo lưu hash, phí, output và kết quả kiểm tra trạng thái `committed`.

### Chạy dApp Testnet

Project [`ckb-simple-dapp/`](reports/week02/06_first_dapp/ckb-simple-dapp/) dùng React 18, TypeScript, Vite và `@ckb-ccc/connector-react`. Cần Node.js 20.19+ trong nhánh 20 hoặc Node.js 22.12+, npm và ví tương thích CCC ở mạng Testnet.

```bash
cd reports/week02/06_first_dapp/ckb-simple-dapp
npm ci
npm start
```

Mở http://localhost:3010. Kết nối ví, xem live Cell, nhập người nhận và số lượng, chọn **Prepare Transaction** để xem input/output và phí, rồi **Sign & Send** để xác nhận qua ví. Ví cần có CKB Testnet để chuyển tiền và trả phí.

Kiểm tra từ thư mục dApp:

```bash
npm run typecheck
npm run build
```

Hướng dẫn chi tiết nằm trong [README của dApp](reports/week02/06_first_dapp/ckb-simple-dapp/README.md).

## `reports/week03/`

[`weekly_report.md`](reports/week03/weekly_report.md) mô tả việc viết và kiểm tra CKB Script bằng Rust. Mã hợp đồng nằm chung trong workspace [`02_rust_setup/ckb-rust-script/`](reports/week03/02_rust_setup/ckb-rust-script/); mock và ảnh debugger được tách theo bài.

| Thư mục | Bài | Nội dung |
|---|---|---|
| [`01_validation_model/`](reports/week03/01_validation_model/) | Validation Model | Đọc giao dịch tuần 2, tính phí và đếm Lock/Type Script Group |
| [`02_rust_setup/`](reports/week03/02_rust_setup/) | Môi trường Rust | Kiểm tra toolchain, cấu hình Clang và build hợp đồng `hello-world` |
| [`03_script_basics/`](reports/week03/03_script_basics/) | Script cơ bản | Hợp đồng `script-basics` so sánh script args với dữ liệu output Cell 0 |
| [`04_script_debugging/`](reports/week03/04_script_debugging/) | Debugging | Ba mock cho dữ liệu đúng, dữ liệu sai và args rỗng |
| [`05_custom_lock_script/`](reports/week03/05_custom_lock_script/) | Custom Lock | Hợp đồng `custom-lock` kiểm tra Blake2b-256 của preimage trong witness |
| [`06_type_script_udt/`](reports/week03/06_type_script_udt/) | Type Script và UDT | Hợp đồng `simple-udt` kiểm tra tổng token, burn, dữ liệu sai và tràn `u128` |

Workspace có bốn hợp đồng: `hello-world`, `script-basics`, `custom-lock` và `simple-udt`. Môi trường ghi nhận trong báo cáo dùng Rust/Cargo 1.100.0, Clang 18.1.3, CKB Debugger 1.1.1 và target `riscv64imac-unknown-none-elf`.

### Build hợp đồng Rust

Cần Rust/Cargo, GNU Make và bộ LLVM/Clang có compiler, archiver và objcopy. Với môi trường Clang 18 như trong báo cáo:

```bash
cd reports/week03/02_rust_setup/ckb-rust-script
rustup target add riscv64imac-unknown-none-elf
export PATH="/usr/lib/llvm-18/bin:$PATH"
make build CLANG=/usr/bin/clang-18
```

Binary được tạo trong `build/release/`. Điều chỉnh đường dẫn Clang và LLVM theo máy đang dùng.

### Chạy mock bằng CKB Debugger

Các mock đã nhúng binary hợp đồng trong Cell dependency data, nên có thể chạy trực tiếp với CKB Debugger mà không build lại. Từ thư mục gốc repo:

```bash
cd reports/week03
ckb-debugger --tx-file 04_script_debugging/mocks/valid_data.json --script input.0.lock --mode fast
ckb-debugger --tx-file 05_custom_lock_script/mocks/valid_unlock.json --script input.0.lock --mode fast
ckb-debugger --tx-file 06_type_script_udt/mocks/valid_transfer.json --script input.0.type --mode fast
```

Ba ví dụ hợp lệ có `Run result: 0`. Báo cáo ghi lại mã trả về và cycle count cho tổng cộng 12 trường hợp hợp lệ và bị từ chối.

`custom-lock` là bài tập hash lock, chỉ kiểm tra preimage. `simple-udt` chỉ kiểm tra tổng output không vượt tổng input, cho phép burn và chưa có Owner Mode để phát hành token. Lệnh debugger chọn một Script Group; riêng mock UDT dùng lock giả, nên kết quả chạy Type Script chưa chứng minh toàn bộ giao dịch hợp lệ.

## `reports/week04/`

[`weekly_report.md`](reports/week04/weekly_report.md) ghi lại sáu bài thực hành WebAssembly, Type ID, JavaScript Type Script, tối ưu cycles và Molecule. [README tuần 4](reports/week04/README.md) hướng dẫn cài dependency, build từ source và chạy từng nhóm kiểm tra.

| Thư mục | Bài | Kết quả và bằng chứng |
|---|---|---|
| [`01_webassembly_on_ckb/`](reports/week04/01_webassembly_on_ckb/) | WebAssembly on CKB | Fibonacci từ AssemblyScript qua WASM và C tới RISC-V; năm input đúng. [Ảnh thực thi](reports/week04/01_webassembly_on_ckb/images/05_execution_result.png) |
| [`02_type_id/`](reports/week04/02_type_id/) | Type ID | Tạo hai Cell 200 CKB, cập nhật Cell A giữ Type ID và từ chối output trùng. [Ảnh cập nhật](reports/week04/02_type_id/images/04_cell_update.png) |
| [`03_advanced_duktape/`](reports/week04/03_advanced_duktape/) | Counter JavaScript | Dùng QuickJS qua `ckb-js-vm`; 12 test có `await` verifier. [Ảnh kiểm thử](reports/week04/03_advanced_duktape/images/06_final_verification.png) |
| [`04_performant_wasm/`](reports/week04/04_performant_wasm/) | Compiler optimization | Cùng hàm sum-of-squares, cycles 112.231 → 112.119, giảm 0,10%. [Ảnh so sánh](reports/week04/04_performant_wasm/images/06_performance_comparison.png) |
| [`05_cycle_optimization/`](reports/week04/05_cycle_optimization/) | Algorithm optimization | Vòng lặp → công thức tổng; cycles 556.411 → 870, giảm 99,84%. [Ảnh so sánh](reports/week04/05_cycle_optimization/images/06_final_comparison.png) |
| [`06_molecule_serialization/`](reports/week04/06_molecule_serialization/) | Molecule | Profile bốn field, 46 byte, mười validation case và Devnet readback. [Ảnh xác minh](reports/week04/06_molecule_serialization/images/06_onchain_verification.png) |

Các thư mục `images/` giữ ảnh minh chứng. Artifact `build/`, `dist/` và dependency `node_modules/` được Git bỏ qua. Script [`build-wasm.sh`](reports/week04/build-wasm.sh) tái tạo WASM, generated C, runtime header và RISC-V ELF cho bài 01 và 04; bài 05 có `build-riscv.sh` riêng. Build cần WABT 1.0.34, GCC native và Docker toolchain như trong README tuần 4; test counter cần pnpm và `ckb-debugger`.

Cycle counts được đo cho toàn bộ harness với các input cố định, không phải chi phí của cả giao dịch. Counter dùng mock với always-success lock. Các giao dịch Type ID và Molecule thuộc Devnet local đã có; trạng thái trong báo cáo dựa trên ảnh lưu, và một Devnet mới sẽ không có các transaction hash đó. Molecule validator chạy phía client, chưa được cưỡng chế bằng Type Script on-chain.
