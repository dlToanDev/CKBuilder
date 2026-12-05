#!/usr/bin/env bash
set -euo pipefail

WEEK_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
VARIANT="${1:-fibonacci}"

case "$VARIANT" in
  fibonacci)
    cd "$WEEK_DIR/01_webassembly_on_ckb"
    MODULE=fib
    OUTPUT_DIR=build
    ASC_OPTIONS=(--optimizeLevel 3 --shrinkLevel 0 --noExportMemory)
    ;;
  baseline|optimized)
    cd "$WEEK_DIR/04_performant_wasm"
    MODULE=benchmark
    OUTPUT_DIR="build/$VARIANT"
    ASC_OPTIONS=(--optimizeLevel 0 --shrinkLevel 0)
    if [[ "$VARIANT" == optimized ]]; then
      ASC_OPTIONS=(--optimizeLevel 3 --shrinkLevel 0)
    fi
    ;;
  *) echo "Usage: bash build-wasm.sh fibonacci|baseline|optimized" >&2; exit 1 ;;
esac

# WABT 1.0.34 from Ubuntu supplies these headers and native runtime sources.
mkdir -p "$OUTPUT_DIR" build/runtime build/ckb-runtime
cp /usr/include/wasm-rt.h /usr/include/wasm-rt-exceptions.h build/runtime/
cp /usr/share/wabt/wasm2c/wasm-rt-* build/runtime/
cp build/runtime/*.h build/ckb-runtime/
# The freestanding CKB runtime has no thread-local storage implementation.
sed -i -e 's/#define WASM_RT_THREAD_LOCAL __declspec(thread)/#define WASM_RT_THREAD_LOCAL/' \
  -e 's/#define WASM_RT_THREAD_LOCAL _Thread_local/#define WASM_RT_THREAD_LOCAL/' \
  build/ckb-runtime/wasm-rt.h

node node_modules/assemblyscript/bin/asc.js "src/$MODULE.ts" --runtime stub \
  "${ASC_OPTIONS[@]}" --outFile "$OUTPUT_DIR/$MODULE.wasm" \
  --textFile "$OUTPUT_DIR/$MODULE.wat"
wasm-validate "$OUTPUT_DIR/$MODULE.wasm"
wasm2c "$OUTPUT_DIR/$MODULE.wasm" -o "$OUTPUT_DIR/$MODULE.c" --module-name "$MODULE"

docker run --rm --user "$(id -u):$(id -g)" \
  -v "$PWD:/workspace" -w /workspace \
  --entrypoint riscv64-unknown-linux-gnu-gcc \
  nervos/ckb-riscv-gnu-toolchain:gnu-focal-20230214 \
  -O2 -march=rv64imac -mabi=lp64 -ffreestanding -fno-stack-protector \
  -fno-pie -no-pie -DNDEBUG -DWASM_RT_USE_MMAP=0 \
  -ffunction-sections -fdata-sections -msmall-data-limit=0 -nostdlib -static \
  "-I$OUTPUT_DIR" -Ibuild/ckb-runtime -Ibuild/runtime \
  src/main.c src/ckb_runtime.c "$OUTPUT_DIR/$MODULE.c" \
  -Wl,--gc-sections,--no-relax,-e,_start -o "$OUTPUT_DIR/${MODULE}_riscv64"

if [[ "$VARIANT" == fibonacci ]]; then
  gcc -O2 -Ibuild -Ibuild/runtime src/main.c build/fib.c \
    build/runtime/wasm-rt-impl.c build/runtime/wasm-rt-exceptions-impl.c \
    -o build/fib_native
  ./build/fib_native
  node src/test-wasm.cjs
fi
