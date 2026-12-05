/// <reference types="assemblyscript/std/assembly" />

export function fib(n: i32): i32 {
  let a: i32 = 0;
  let b: i32 = 1;

  for (let i: i32 = 0; i < n; i++) {
    const next: i32 = a + b;
    a = b;
    b = next;
  }

  return a;
}
