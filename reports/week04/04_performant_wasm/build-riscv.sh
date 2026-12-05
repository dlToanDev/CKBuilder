#!/usr/bin/env bash

set -e

MODE="${1:-baseline}"

docker run --rm \
  -v "$PWD:/workspace" \
  -w /workspace \
  --entrypoint /bin/bash \
  nervos/ckb-riscv-gnu-toolchain:gnu-focal-20230214 \
  -c "
    riscv64-unknown-linux-gnu-gcc \
      -O2 \
      -march=rv64imac \
      -mabi=lp64 \
      -ffreestanding \
      -fno-stack-protector \
      -fno-pie \
      -no-pie \
      -DNDEBUG \
      -DWASM_RT_USE_MMAP=0 \
      -ffunction-sections \
      -fdata-sections \
      -msmall-data-limit=0 \
      -nostdlib \
      -static \
      -Ibuild/$MODE \
      -Ibuild/ckb-runtime \
      -Ibuild/runtime \
      src/main.c \
      src/ckb_runtime.c \
      build/$MODE/benchmark.c \
      -Wl,--gc-sections,--no-relax,-e,_start \
      -o build/$MODE/benchmark_riscv64
  "
