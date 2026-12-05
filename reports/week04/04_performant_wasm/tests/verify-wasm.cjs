const fs = require("node:fs");
const assert = require("node:assert/strict");

async function main() {
  const tests = [
    [0, 0],
    [10, 285],
    [100, 328350],
    [1000, 332833500],
    [10000, 2570853208]
  ];

  for (const mode of ["baseline", "optimized"]) {
    const path = `build/${mode}/benchmark.wasm`;
    const bytes = fs.readFileSync(path);

    const { instance } = await WebAssembly.instantiate(bytes);

    console.log(`\n=== ${mode.toUpperCase()} WASM ===`);
    console.log(`Binary Size: ${bytes.length} bytes`);

    for (const [input, expected] of tests) {
      const result = instance.exports.benchmark(input) >>> 0;

      assert.equal(result, expected);

      console.log(`benchmark(${input}) = ${result} | PASS`);
    }
  }

  console.log("\nTotal Tests: 10/10 PASS");
  console.log("WASM Verification: SUCCESS");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
