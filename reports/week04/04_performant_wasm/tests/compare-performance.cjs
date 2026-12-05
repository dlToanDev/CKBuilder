const fs = require("node:fs");
const assert = require("node:assert/strict");

function collect(mode) {
  const dir = `build/${mode}`;

  const log = fs.readFileSync(
    `${dir}/execution.log`, "utf8"
  );

  const cycles = log.match(/All cycles:\s*([\d,]+)/);
  const result = log.match(/Run result:\s*(-?\d+)/);

  assert.ok(cycles, `${mode}: Missing cycles`);
  assert.ok(result, `${mode}: Missing exit code`);

  return {
    wasm: fs.statSync(
      `${dir}/benchmark.wasm`
    ).size,
    riscv: fs.statSync(
      `${dir}/benchmark_riscv64`
    ).size,
    cycles: Number(cycles[1].replace(/,/g, "")),
    exitCode: Number(result[1])
  };
}

function reduction(before, after) {
  return ((before - after) / before * 100).toFixed(2) + "%";
}

const baseline = collect("baseline");
const optimized = collect("optimized");

assert.equal(baseline.exitCode, 0);
assert.equal(optimized.exitCode, 0);

console.log("=== Performance Comparison ===");

console.table([
  {
    Metric: "WASM Size (bytes)",
    Baseline: baseline.wasm,
    Optimized: optimized.wasm,
    Reduction: reduction(baseline.wasm, optimized.wasm)
  },
  {
    Metric: "RISC-V Size (bytes)",
    Baseline: baseline.riscv,
    Optimized: optimized.riscv,
    Reduction: reduction(baseline.riscv, optimized.riscv)
  },
  {
    Metric: "Execution Cycles",
    Baseline: baseline.cycles,
    Optimized: optimized.cycles,
    Reduction: reduction(baseline.cycles, optimized.cycles)
  }
]);

console.log("=== Final Verification ===");
console.log("Baseline Execution: PASS");
console.log("Optimized Execution: PASS");
console.log("Cycles Saved:", baseline.cycles - optimized.cycles);

console.log("Performance Comparison: SUCCESS");
