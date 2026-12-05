// CKBuilder - Week 04
// Lesson 04: Performant WASM

export function benchmark(n: u32): u32 {
  let result: u32 = 0;

  for (let i: u32 = 0; i < n; i++) {
    result += i * i;
  }

  return result;
}
