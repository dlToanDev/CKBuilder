import { defineConfig } from "vitest/config";

// unit         pure functions, no network and no Fiber node
// integration  the real HTTP app and a real SQLite file, with a FAKE Fiber node
// devnet       the running Week 06 Devnet; these tests spend real Devnet CKB
export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      { test: { name: "integration", include: ["tests/integration/**/*.test.ts"] } },
      { test: { name: "devnet", include: ["tests/devnet/**/*.test.ts"], testTimeout: 60_000, hookTimeout: 60_000, fileParallelism: false } },
    ],
  },
});
