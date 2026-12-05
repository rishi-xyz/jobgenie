/**
 * Validated environment variables.
 *
 * Import `env` from here instead of touching `process.env` directly. A missing
 * or malformed variable fails fast at startup with a readable message, rather
 * than surfacing as `undefined` three layers deep at runtime — which is how
 * the old `process.env.GEMINI_API_KEY!` non-null assertions behaved.
 *
 * Variables are grouped by the phase that introduces them. Anything whose
 * feature does not exist yet is `.optional()` so the build stays green; each
 * becomes required in the task that starts reading it.
 *
 * To build without a populated environment (CI typecheck, Docker image build):
 *   SKIP_ENV_VALIDATION=1 bun run build
 */
import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  server: {
    // ---- Core ------------------------------------------------------------
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

    /** Postgres connection string. Local dev points at the Docker container on 5433. */
    DATABASE_URL: z.string().url(),

    // ---- Auth ------------------------------------------------------------
    // These use Better Auth's conventional names from the start. NextAuth v4
    // reads them via src/lib/authprovider.ts until task 2.1 replaces it, which
    // is why they are not called NEXT_AUTH_SECRET / GOOGLE_SECRET any more:
    // those were the old code's names and contradicted the README.
    BETTER_AUTH_SECRET: z
      .string()
      .min(32, "must be >= 32 chars; generate with: openssl rand -base64 32"),
    BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),

    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    GITHUB_CLIENT_ID: z.string().min(1),
    GITHUB_CLIENT_SECRET: z.string().min(1),

    /**
     * NextAuth v4 reads this from process.env itself for production callback
     * URLs. Unused in dev, and removed entirely by task 2.1.
     */
    NEXTAUTH_URL: z.string().url().optional(),

    // ---- AI providers ----------------------------------------------------
    /**
     * No longer read by anything.
     *
     * It was required until task 3.7 moved the four features onto the gateway
     * and deleted the last `new GoogleGenerativeAI(...)`. Gemini is now
     * reachable only as a per-user BYOK provider, with the key coming from the
     * encrypted vault rather than the environment. Kept optional so an
     * existing .env does not fail validation; delete it from yours.
     *
     * @deprecated
     */
    GEMINI_API_KEY: z.string().min(1).optional(),

    /**
     * Cloudflare Workers AI — the shared free tier.
     *
     * Optional rather than required: with neither this nor OPENROUTER_API_KEY
     * set, the gateway returns a typed NoProviderError that the UI renders as
     * "add your own key", which is a working state for a BYOK-only deployment.
     */
    CLOUDFLARE_ACCOUNT_ID: z.string().min(1).optional(),
    CLOUDFLARE_API_TOKEN: z.string().min(1).optional(),

    /** Server-side OpenRouter fallback. Users supply their own key via BYOK. */
    OPENROUTER_API_KEY: z.string().min(1).optional(),

    /**
     * Llama Guard moderation on AI input and output (task 3.5).
     *
     * Off by default: it adds a second model call to every request, which on
     * the shared tier competes for the same account-wide neuron budget as the
     * generation itself. Turn it on for a public deployment.
     */
    AI_MODERATION_ENABLED: z
      .string()
      .optional()
      .transform((v) => v === "1" || v?.toLowerCase() === "true")
      .pipe(z.boolean()),

    // ---- Quotas & BYOK (task 3.2 / 3.3) ----------------------------------
    /**
     * AES-256-GCM key for the BYOK vault: 32 raw bytes, base64 encoded.
     * Generate with: openssl rand -base64 32
     * Required by task 3.2. Rotating it invalidates every stored user key.
     */
    ENCRYPTION_KEY: z
      .string()
      .refine((v) => {
        try {
          return Buffer.from(v, "base64").length === 32;
        } catch {
          return false;
        }
      }, "must be exactly 32 bytes base64-encoded; generate with: openssl rand -base64 32")
      .optional(),

    /** Per-user daily token ceiling on the shared free tier. See task 3.3. */
    DAILY_TOKEN_LIMIT: z.coerce.number().int().positive().default(50_000),

    // ---- Scheduler (task 5.2) --------------------------------------------
    /** Shared secret guarding /api/cron/*. Required once cron routes exist. */
    CRON_SECRET: z.string().min(16).optional(),

    // ---- Observability ---------------------------------------------------
    // "silent" is a real pino level and the one the test suite wants; it was
    // missing from this list, so LOG_LEVEL=silent failed validation.
    LOG_LEVEL: z
      .enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"])
      .default("info"),
  },

  /**
   * Client-exposed variables. Anything listed here is inlined into the browser
   * bundle, so it must never hold a secret. Empty for now by design.
   */
  client: {},

  /**
   * Next.js only inlines NEXT_PUBLIC_* at build time, so client vars must be
   * destructured by hand here. Server vars are read from process.env directly.
   * Empty while `client` is empty.
   */
  experimental__runtimeEnv: {},

  /** Treat `FOO=` in a .env file as unset rather than as an empty string. */
  emptyStringAsUndefined: true,

  /** Escape hatch for builds with no real environment (CI, Docker). */
  skipValidation:
    process.env.SKIP_ENV_VALIDATION === "1" || process.env.SKIP_ENV_VALIDATION === "true",
});
