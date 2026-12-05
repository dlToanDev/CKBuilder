# Week 05 — Advanced sUDT

Mint token CKBA trên OffCKB Devnet local tại `http://127.0.0.1:8114`.
Các lệnh dưới đây chạy từ thư mục `reports/week05/01_advanced_sudt/`.

## Cấu hình script

`data/system-scripts.json` là bản export của OffCKB, gồm các khóa `devnet`,
`testnet`, `mainnet`. `src/devnet.ts` ánh xạ `devnet.sudt.script` sang
`ccc.KnownScript.SUdt`; cấu hình Secp256k1 và DAO vẫn lấy từ genesis của node.
Đưa nguyên file export vào `scripts` của CCC sẽ gây lỗi
`No script information was found for SUdt on ckt`.

Nếu đã tạo lại Devnet, export lại thông tin deployment cho chain đang dùng:

```bash
offckb system-scripts --output data/system-scripts.json
```

## Kiểm tra và chạy

```bash
npm ci
npm test
node --import tsx src/inspect-config.ts
```

Regression tests dùng RPC giả lập và khóa dummy, không gửi giao dịch.
Để mint, bật Devnet và thiết lập `CKB_PRIVATE_KEY` của Account #1 trong môi trường
terminal rồi chạy:

```bash
node --import tsx src/mint-token.ts
```

Script kiểm tra dependency còn live, quyền issuer và token Cell hiện có trước
khi gửi giao dịch mint. Lần chạy đầu ghi transaction vào `data/mint-record.json`;
nếu record đã tồn tại thì script xác minh lại giao dịch đó.
