/**
 * Shared between playwright.config.ts (which boots the app with these) and the
 * fixtures (which write sessions the app must accept). Kept in one place so the
 * two cannot drift.
 */

export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

/** The tmpfs database from the compose `test` profile (bun run db:test:up). */
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ??
  "postgresql://jobgenie:jobgenie@localhost:5435/jobgenie_test?schema=public";

/**
 * The app under test signs session cookies with this, and the fixtures sign
 * theirs with it too. It exists only for this suite and the throwaway server
 * it starts; it guards nothing.
 */
export const E2E_AUTH_SECRET = "e2e-only-better-auth-secret-guards-nothing-0123456789";

/**
 * Stands in for a shared OpenRouter key so the model chain is non-empty and a
 * request reaches the quota check. It cannot leave the machine: the test
 * server's outbound HTTP goes to a closed port (see playwright.config.ts).
 */
export const E2E_PLACEHOLDER_PROVIDER_KEY = "e2e-placeholder-never-sent";
