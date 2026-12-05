#!/usr/bin/env bash

set -euo pipefail

MODE="${1:-baseline}"

case "$MODE" in
    baseline|optimized) ;;
    *) echo "Invalid mode"; exit 1 ;;
esac

mkdir -p "build/$MODE"

docker run --rm \
  -v "$PWD:/workspace" \
  -w /workspace \
  --entrypoint /bin/bash \
  nervos/ckb-riscv-gnu-toolchain:gnu-focal-20230214 \
  -c "
    riscv64-unknown-linux-gnu-gcc \
      -O2 \
      -fno-lto \
      -march=rv64imac \
      -mabi=lp64 \
      -ffreestanding \
      -fno-stack-protector \
      -fno-pie \
      -no-pie \
      -ffunction-sections \
      -fdata-sections \
      -msmall-data-limit=0 \
      -nostdlib \
      -static \
      src/main.c \
      src/ckb_runtime.c \
      src/$MODE.c \
      -Wl,--gc-sections,--no-relax,-e,_start \
      -o build/$MODE/sum_riscv64
  "

test -s "build/$MODE/sum_riscv64"

echo "RISC-V Build: SUCCESS"
