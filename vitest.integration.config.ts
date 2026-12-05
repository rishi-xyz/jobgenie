import { resolve } from "node:path";

import { defineConfig } from "vitest/config";

/**
 * Integration tests: these require the Docker Postgres from docker-compose.yml.
 *
 *   bun run db:up && bun run test:integration
 *
 * Separate from the unit config so CI can run the fast suite unconditionally
 * and the database-backed one only where a service container exists.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "src"),
      "@public": resolve(import.meta.dirname, "public"),
      "server-only": resolve(import.meta.dirname, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    // tests/rag is the retrieval-quality harness: same requirements (a real
    // Postgres with pgvector), and it reports numbers rather than only
    // passing or failing.
    include: ["tests/integration/**/*.test.ts", "tests/rag/**/*.test.ts"],
    setupFiles: ["tests/setup/env.ts"],
    globals: false,
    // These share one database, so they must not run concurrently.
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
