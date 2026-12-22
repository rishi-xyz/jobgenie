import { randomBytes, randomUUID } from "node:crypto";

import { test as base, expect } from "@playwright/test";
import { makeSignature } from "better-auth/crypto";
import pg from "pg";

import { E2E_AUTH_SECRET, E2E_BASE_URL, E2E_DATABASE_URL } from "./env";

/**
 * Signed-in browsers without an OAuth round trip.
 *
 * Driving Google or GitHub from a test is neither possible offline nor
 * something to point a suite at, and most tests need a user, not a sign-in
 * flow (tests/e2e/password-auth.spec.ts covers the email form). So the fixture
 * does what Better Auth does after a successful callback: it writes a `user`
 * and a `session` row and sets the signed session cookie. Everything after
 * that, the cookie check, the database lookup and the role, is the app's own
 * code path, unmodified. There is no test-only backdoor in the app.
 *
 * Each test gets its own user, so the suite runs in parallel against one
 * database, and the user is deleted afterwards (sessions, profile and usage
 * cascade).
 */

type SignInOptions = {
  role?: "user" | "admin";
  /** Writes a profile with `onboardedAt`, so onboarded-only pages render. */
  onboarded?: boolean;
  /**
   * Sets a daily limit and marks all of it used today, so the next AI request
   * is refused by the quota before it reaches a provider.
   */
  spentAllowance?: number;
};

type TestUser = { id: string; email: string };

type Fixtures = {
  db: pg.Pool;
  signIn: (options?: SignInOptions) => Promise<TestUser>;
  /**
   * Every Content-Security-Policy violation the page reported. Automatic: any
   * test that ends with one fails, so the whole suite doubles as a check that
   * the policy (src/lib/csp.ts) breaks nothing. A test that triggers one on
   * purpose empties it after asserting.
   */
  cspViolations: string[];
};

const pool = new pg.Pool({ connectionString: E2E_DATABASE_URL, max: 4 });

/** Better Auth's cookie name on plain http; an https base URL adds `__Secure-`. */
const SESSION_COOKIE = "better-auth.session_token";

/**
 * Today's UTC day as `YYYY-MM-DD`. A string, not a Date: node-postgres sends a
 * Date in the local zone, which a `date` column can read as the previous day.
 */
function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

// The fixture callback is Playwright's `use`, renamed: react-hooks lints any
// call to a function named `use` as React's hook.
export const test = base.extend<Fixtures>({
  db: async ({}, provide) => {
    await provide(pool);
  },

  cspViolations: [
    async ({ page }, provide) => {
      const violations: string[] = [];
      // The event carries the directive; the console line is Chrome's own.
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          console.error(`CSP violation: ${event.effectiveDirective} ${event.blockedURI}`);
        });
      });
      page.on("console", (message) => {
        const text = message.text();
        if (/Content Security Policy|CSP violation/.test(text)) violations.push(text);
      });

      await provide(violations);

      expect(violations, "the page reported CSP violations").toEqual([]);
    },
    { auto: true },
  ],

  signIn: async ({ context }, provide) => {
    const created: string[] = [];

    await provide(async (options = {}) => {
      const id = `e2e-${randomUUID()}`;
      const email = `${id}@e2e.test`;
      created.push(id);

      await pool.query(
        `INSERT INTO "user" (id, name, email, "emailVerified", role, "dailyTokenLimitOverride", "updatedAt")
         VALUES ($1, $2, $3, true, $4, $5, now())`,
        [id, "E2E User", email, options.role ?? "user", options.spentAllowance ?? null],
      );

      if (options.onboarded) {
        await pool.query(
          `INSERT INTO profile (id, "userId", industry, "subIndustry", skills, "targetRoles", "onboardedAt", "updatedAt")
           VALUES ($1, $2, 'tech', 'software-development', ARRAY['TypeScript'], ARRAY['Backend Engineer'], now(), now())`,
          [`profile-${id}`, id],
        );
      }

      if (options.spentAllowance !== undefined) {
        await pool.query(
          `INSERT INTO daily_usage (id, "userId", day, "tokensUsed", "requestCount", "updatedAt")
           VALUES ($1, $2, $3::date, $4, 0, now())`,
          [`usage-${id}`, id, utcDay(), options.spentAllowance],
        );
      }

      const token = randomBytes(24).toString("base64url");
      await pool.query(
        `INSERT INTO session (id, token, "userId", "expiresAt", "updatedAt")
         VALUES ($1, $2, $3, now() + interval '1 hour', now())`,
        [`session-${id}`, token, id],
      );

      const signature = await makeSignature(token, E2E_AUTH_SECRET);
      await context.addCookies([
        {
          name: SESSION_COOKIE,
          value: encodeURIComponent(`${token}.${signature}`),
          url: E2E_BASE_URL,
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);

      return { id, email };
    });

    if (created.length) {
      // ai_request_log keeps its rows when a user goes (SET NULL, for the
      // audit trail), so they are removed first or they outlive the test.
      await pool.query(`DELETE FROM ai_request_log WHERE "userId" = ANY($1)`, [created]);
      await pool.query(`DELETE FROM "user" WHERE id = ANY($1)`, [created]);
    }
  },
});

export { expect };
