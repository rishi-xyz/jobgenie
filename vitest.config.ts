import { resolve } from "node:path";

import { defineConfig } from "vitest/config";

/**
 * Two projects.
 *
 *  - `unit` needs nothing: no database, no network. This is what CI runs on
 *    every push and what `bun run test` runs by default.
 *  - `integration` talks to the Docker Postgres and is opt-in via
 *    `bun run test:integration`, because the quota reservation's correctness
 *    is a property of real concurrent Postgres transactions and cannot be
 *    demonstrated with a mock.
 *
 * Browser-level flows live in Playwright (playwright.config.ts).
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "src"),
      "@public": resolve(import.meta.dirname, "public"),
      // Resolved by the Next bundler in a real build, not a real package.
      "server-only": resolve(import.meta.dirname, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    // Default run: unit only. Integration is selected by its own script.
    include: ["tests/unit/**/*.test.ts"],
    // Populates process.env before @/env is first imported.
    setupFiles: ["tests/setup/env.ts"],
    globals: false,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      include: ["src/**"],
      exclude: ["src/generated/**", "src/app/**", "src/components/**"],
    },
  },
});
