import type { AiFeature, AiProvider } from "@/generated/prisma/enums";

/**
 * The model catalogue.
 *
 * Kept as data in one file so that adding a model, changing a default or
 * reordering a fallback chain is a one-line edit rather than a hunt through
 * four action files — which is where the model id `"gemini-2.0-flash"` was
 * hardcoded four separate times.
 *
 * ## Free-tier reality
 *
 * Cloudflare Workers AI's free allowance is **10,000 neurons per day, shared
 * across the whole account** — not per user. It resets at 00:00 UTC. That is
 * the real ceiling on the shared tier here, so DAILY_TOKEN_LIMIT must sit well
 * under it and BYOK is the honest answer for heavy use. Cloudflare's
 * 2026-07-28 changelog also restricted some heavier models on the free Workers
 * plan, which surfaces as a 403 with code 5035; such a model is treated as
 * unavailable and the chain falls through.
 *
 * OpenRouter's `:free` model list is a moving target: models appear, get rate
 * limited, and are withdrawn without notice. The chain therefore always has
 * more than one entry, and an unknown-model error is treated as a fallback
 * signal rather than a hard failure. Re-check this list periodically; it is
 * the one part of the AI layer guaranteed to drift.
 */

/** Workers AI text models, cheapest/fastest first. */
export const WORKERS_AI_MODELS = {
  fast: "@cf/meta/llama-3.1-8b-instruct-fast",
  balanced: "@cf/meta/llama-3.1-8b-instruct",
  large: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
} as const;

/** Input and output moderation (task 3.5). */
export const WORKERS_AI_GUARD_MODEL = "@cf/meta/llama-guard-3-8b";

/**
 * Embeddings (task 4.1). 1024 dimensions, which is pinned in the migration's
 * `vector(1024)` column — changing this model means writing a migration.
 */
export const WORKERS_AI_EMBEDDING_MODEL = "@cf/baai/bge-m3";
export const EMBEDDING_DIMENSIONS = 1024;

/**
 * Texts per embedding request.
 *
 * `workers-ai-provider` defaults `maxEmbeddingsPerCall` to 3,000, which the
 * Workers AI REST endpoint will not accept — it caps a `text` array at 100.
 * Left at the default, the first backfill batch would fail with a 400 rather
 * than being split, so this is set explicitly wherever the model is built.
 */
export const EMBEDDING_BATCH_SIZE = 96;

/**
 * Concurrent embedding requests.
 *
 * Deliberately low. The free allowance is 10,000 neurons per day for the whole
 * account, so a backfill that saturates the API also starves every interactive
 * feature of the same budget — and Workers AI rate limits per account, not per
 * key. Two in flight keeps a backfill moving without crowding out a user
 * waiting on a cover letter.
 */
export const EMBEDDING_MAX_PARALLEL = 2;

/** Per-batch timeout. Embeddings are fast; a hung socket is not. */
export const EMBEDDING_TIMEOUT_MS = 30_000;

/** Reranker for hybrid retrieval (task 4.2). */
export const WORKERS_AI_RERANK_MODEL = "@cf/baai/bge-reranker-base";

/** OpenRouter free-tier models, used as the second leg of the shared chain. */
export const OPENROUTER_FREE_MODELS = {
  balanced: "meta-llama/llama-3.3-70b-instruct:free",
  reasoning: "deepseek/deepseek-chat-v3-0324:free",
  small: "google/gemma-3-27b-it:free",
} as const;

/** Default model when a BYOK OpenRouter key is present (full catalogue). */
export const OPENROUTER_BYOK_DEFAULT = "anthropic/claude-sonnet-4.5";

export type ModelSpec = {
  provider: AiProvider;
  modelId: string;
  /** Hard ceiling on generated tokens, so one call cannot eat a day's quota. */
  maxOutputTokens: number;
  /** Lower is more deterministic. Structured extraction wants low. */
  temperature: number;
};

/**
 * Per-feature tuning.
 *
 * `maxOutputTokens` is the lever that stops a single request from consuming
 * the entire daily allowance — the previous code set no limit at all, so a
 * runaway generation was bounded only by the provider's own default.
 */
type FeatureConfig = {
  /** Which Workers AI tier this feature needs. */
  tier: keyof typeof WORKERS_AI_MODELS;
  maxOutputTokens: number;
  temperature: number;
  /**
   * Share of the daily allowance one feature may consume, 0..1. Prevents a
   * resume roast from spending everything before a cover letter is written.
   */
  dailyShare: number;
};

export const FEATURE_CONFIG: Record<AiFeature, FeatureConfig> = {
  INDUSTRY_INSIGHTS: { tier: "large", maxOutputTokens: 1_500, temperature: 0.2, dailyShare: 0.2 },
  COVER_LETTER: { tier: "large", maxOutputTokens: 1_200, temperature: 0.6, dailyShare: 0.3 },
  RESUME_IMPROVE: { tier: "balanced", maxOutputTokens: 800, temperature: 0.5, dailyShare: 0.25 },
  RESUME_ROAST: { tier: "large", maxOutputTokens: 2_000, temperature: 0.4, dailyShare: 0.3 },
  QUIZ_GENERATE: { tier: "large", maxOutputTokens: 2_000, temperature: 0.7, dailyShare: 0.3 },
  QUIZ_FEEDBACK: { tier: "fast", maxOutputTokens: 500, temperature: 0.4, dailyShare: 0.15 },
  JOB_MATCH: { tier: "fast", maxOutputTokens: 600, temperature: 0.1, dailyShare: 0.25 },
  LEARNING_PLAN: { tier: "balanced", maxOutputTokens: 1_500, temperature: 0.4, dailyShare: 0.25 },
  CHAT: { tier: "large", maxOutputTokens: 1_500, temperature: 0.6, dailyShare: 0.4 },
  EMBEDDING: { tier: "fast", maxOutputTokens: 0, temperature: 0, dailyShare: 0.3 },
};

/** Per-call timeout. Generation is slow; a hung socket should not be. */
export const AI_TIMEOUT_MS = 60_000;

/** Retries per provider before moving to the next leg of the chain. */
export const AI_MAX_RETRIES = 1;

/**
 * Hard caps on untrusted text pushed into a prompt (task 3.5). Characters, not
 * tokens, because the check runs before tokenisation. Generous enough for a
 * real job posting, small enough that a pasted book cannot blow the context.
 */
export const INPUT_LIMITS = {
  jobDescription: 20_000,
  resumeText: 30_000,
  bio: 2_000,
  freeText: 8_000,
  chatMessage: 4_000,
} as const;
