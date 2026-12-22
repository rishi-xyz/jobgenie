import { defineConfig, devices } from "@playwright/test";

import {
  E2E_AUTH_SECRET,
  E2E_BASE_URL,
  E2E_DATABASE_URL,
  E2E_PLACEHOLDER_PROVIDER_KEY,
  E2E_PORT,
} from "./tests/e2e/support/env";

/**
 * End-to-end tests (task 7.1).
 *
 * `webServer` builds and boots the production server itself, so
 * `bun run test:e2e` works from a cold checkout once the throwaway database is
 * up (bun run db:test:up). It never touches the dev database.
 *
 * The server cannot reach the internet. `next start` runs with every outbound
 * HTTP request routed to a closed local port (NODE_USE_ENV_PROXY makes Node's
 * fetch honour HTTPS_PROXY), so a code path that calls a provider fails fast
 * in-process instead of sending anything. That is a guarantee, where "no test
 * gets that far" was only a hope: the first run of this suite sent a real
 * request from the dashboard's insight generation. The build is left alone,
 * because next/font downloads its fonts then.
 *
 * On top of that:
 *  - No embedding provider (Cloudflare unset), so retrieval fails fast and
 *    grounding degrades to nothing, as on a fresh clone.
 *  - A placeholder OpenRouter key, so a generation request has a model chain
 *    and reaches the quota check, which is what the allowance test exercises.
 *  - A suite-only auth secret, which tests/e2e/support/fixtures.ts signs its
 *    session cookies with.
 *
 * Empty strings rather than omissions: `next start` fills anything absent from
 * .env, and an explicitly empty variable is what keeps a developer's real
 * Cloudflare credentials out of the run.
 */
// NODE_USE_ENV_PROXY arrived in Node 24. On anything older it is ignored, the
// block above silently does nothing, and the suite talks to the internet again.
const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor < 24) {
  throw new Error(
    `The e2e suite needs Node 24 or newer to keep its server offline (found ${process.versions.node}).`,
  );
}

const OFFLINE =
  "NODE_USE_ENV_PROXY=1 HTTP_PROXY=http://127.0.0.1:9 HTTPS_PROXY=http://127.0.0.1:9 NO_PROXY=127.0.0.1,localhost";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: E2E_BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `bun run build && ${OFFLINE} bun run start --port ${E2E_PORT}`,
    url: `${E2E_BASE_URL}/api/health`,
    /**
     * Opt-in, not the default. The suite depends on its server's exact
     * configuration (the auth secret the fixtures sign with, the offline
     * proxy), and a default of "reuse whatever answers on the port" once ran
     * the whole suite against some other app that happened to hold it.
     * E2E_REUSE_SERVER=1 is for iterating against a server this config started.
     */
    reuseExistingServer: process.env.E2E_REUSE_SERVER === "1",
    timeout: 240_000,
    env: {
      DATABASE_URL: E2E_DATABASE_URL,
      BETTER_AUTH_SECRET: E2E_AUTH_SECRET,
      BETTER_AUTH_URL: E2E_BASE_URL,
      CLOUDFLARE_ACCOUNT_ID: "",
      CLOUDFLARE_API_TOKEN: "",
      OPENROUTER_API_KEY: E2E_PLACEHOLDER_PROVIDER_KEY,
      AI_MODERATION_ENABLED: "0",
      // Required by src/env.ts at start, never used: no test signs in through a
      // provider. Set here so the suite needs nothing from a developer's .env.
      GOOGLE_CLIENT_ID: "e2e-unused",
      GOOGLE_CLIENT_SECRET: "e2e-unused",
      GITHUB_CLIENT_ID: "e2e-unused",
      GITHUB_CLIENT_SECRET: "e2e-unused",
      LOG_LEVEL: "warn",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
