import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/unit/**/*.test.ts", "tests/db/**/*.test.ts"],
    exclude: ["tests/e2e/**", "node_modules/**"],
    // PGlite (WASM Postgres) instances are memory-heavy; run files one at a time.
    fileParallelism: false,
    // Baseline (Liftoff) WASM compilation only: TurboFan tier-up of the PGlite
    // binary needs a large compiler zone and crashes on low-memory machines.
    execArgv: ["--liftoff-only"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
