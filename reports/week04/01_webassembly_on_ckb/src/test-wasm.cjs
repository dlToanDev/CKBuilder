const fs = require("node:fs");

async function main() {
  const binary = fs.readFileSync("build/fib.wasm");
  const { instance } = await WebAssembly.instantiate(binary);

  const cases = [
    [0, 0],
    [1, 1],
    [5, 5],
    [10, 55],
    [20, 6765],
  ];

  console.log("=== WebAssembly Fibonacci Test ===");

  let passed = 0;

  for (const [n, expected] of cases) {
    const actual = instance.exports.fib(n);
    const ok = actual === expected;

    if (ok) passed++;

    console.log(
      `fib(${n}) = ${actual} | Expected: ${expected} | ${ok ? "PASS" : "FAIL"}`
    );
  }

  console.log("--------------------------------");
  console.log(`Result: ${passed}/${cases.length} passed`);

  if (passed !== cases.length) {
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});