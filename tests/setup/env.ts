/**
 * Test environment.
 *
 * Loaded by vitest before any test module, so `@/env` sees a populated
 * environment on its first evaluation. Validation is left ON deliberately:
 * skipping it also skips every zod `.default()`, which is how an undefined
 * LOG_LEVEL reached pino and crashed the suite.
 *
 * These are syntactically valid but inert values — no test makes a real
 * network call.
 */
// NODE_ENV is typed readonly by @types/node, and vitest already sets it to
// "test", so it is only asserted here rather than assigned.
process.env.TZ = "UTC";
/**
 * The throwaway database from docker-compose.yml's `test` profile, on port
 * 5435 — NOT the development database on 5433, which the integration suite
 * would otherwise truncate. Start it with:  bun run db:test:up
 */
process.env.DATABASE_URL ??=
  process.env.TEST_DATABASE_URL ??
  "postgresql://jobgenie:jobgenie@localhost:5435/jobgenie_test?schema=public";
process.env.BETTER_AUTH_SECRET ??= "test-secret-at-least-32-characters-long!";
process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
process.env.GOOGLE_CLIENT_ID ??= "test-google-client-id";
process.env.GOOGLE_CLIENT_SECRET ??= "test-google-client-secret";
process.env.GITHUB_CLIENT_ID ??= "test-github-client-id";
process.env.GITHUB_CLIENT_SECRET ??= "test-github-client-secret";
/** 32 bytes, base64. A fixed test key so ciphertext is reproducible. */
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
/** The scheduler's bearer token. Long enough to satisfy env.ts's min(16). */
process.env.CRON_SECRET ??= "test-cron-secret-0123456789";
process.env.LOG_LEVEL ??= "silent";
