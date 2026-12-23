import type { AiProvider, AiFeature as StoredAiFeature } from "@/generated/prisma/enums";

/**
 * The features that can make a call. The database enum has two more, for old
 * ledger rows from features that no longer exist.
 */
export type AiFeature = Exclude<StoredAiFeature, "COVER_LETTER" | "RESUME_IMPROVE">;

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
 * waiting on an interview question.
 */
export const EMBEDDING_MAX_PARALLEL = 2;

/** Per-batch timeout. Embeddings are fast; a hung socket is not. */
export const EMBEDDING_TIMEOUT_MS = 30_000;

/** Reranker for hybrid retrieval (task 4.2). */
export const WORKERS_AI_RERANK_MODEL = "@cf/baai/bge-reranker-base";

/**
 * Speech-to-text for a spoken interview.
 *
 * A chain, for the same reason the text models have one: the 2026-07-28
 * changelog restricted the heavier models on the free Workers plan, which
 * surfaces as a 403 with code 5035. Turbo is worth trying first — it is
 * markedly better on accented speech and on technical vocabulary, which is
 * most of what gets said in a software interview — and plain `whisper` is the
 * one that has never been gated.
 *
 * Deepgram's `@cf/deepgram/nova-3` is better again and is deliberately absent:
 * it is a paid partner model, so it would bill an account that this app
 * assumes is on the free allowance.
 */
export const WORKERS_AI_TRANSCRIBE_MODELS = [
  "@cf/openai/whisper-large-v3-turbo",
  "@cf/openai/whisper",
] as const;

/**
 * Text-to-speech for the interviewer's questions.
 *
 * MeloTTS is the free-tier option; it returns MP3 and takes a language code.
 * The voice is not configurable per user — Workers AI exposes one speaker per
 * language here — so `InterviewSession.voice` records the model that spoke,
 * which is what a resumed session needs in order to stay consistent.
 */
export const WORKERS_AI_SPEECH_MODEL = "@cf/myshell-ai/melotts";

/**
 * Hard limits on audio, enforced server-side.
 *
 * `maxAnswerBytes` is the one that matters: it is checked against the actual
 * uploaded length before anything is sent to a provider, so a 200 MB file
 * cannot be turned into a 200 MB transcription bill. Two minutes of mono Opus
 * at the bitrate MediaRecorder produces is comfortably under 1 MB, so the cap
 * is generous for any honest answer and still bounds the damage.
 */
export const AUDIO_LIMITS = {
  maxAnswerBytes: 4 * 1024 * 1024,
  maxAnswerSeconds: 180,
  /** One question, spoken. Longer than this is a monologue, not a question. */
  maxSpeechChars: 700,
} as const;

/**
 * Audio metered in tokens.
 *
 * Workers AI bills neurons, not tokens, and the two are not convertible by any
 * published formula — but this app's whole quota system is denominated in
 * tokens, and audio that cost nothing would be a hole in it: transcription is
 * the single most expensive thing a user can trigger here in a loop.
 *
 * So these are explicit, documented proxies rather than measurements:
 *
 *  - Speech runs about 150 words a minute, and a word is about 1.3 tokens, so
 *    a second of audio is charged as 4 tokens — a little above the true rate, on
 *    purpose, since over-charging is the safe direction.
 *  - Synthesis is charged at the usual 4 characters per token of its input.
 *
 * Both appear in the usage ledger under their own AiFeature, so the real cost
 * of a spoken interview is visible even though the unit is borrowed.
 */
export const AUDIO_TOKEN_COST = {
  perTranscribedSecond: 4,
  perSpokenChar: 0.25,
  /**
   * Bytes per second of recorded audio, used to derive a chargeable duration
   * from the upload itself rather than from a number the client sends. A
   * client that under-reports its duration would otherwise transcribe three
   * minutes for the price of ten seconds. ~24 kbit/s mono Opus.
   */
  bytesPerSecond: 3_000,
} as const;

/**
 * OpenRouter models that cost nothing, in the order they are tried. They serve
 * the shared tier, and a user's own OpenRouter key when it has no credit.
 *
 * Checked against the live catalogue on 2026-12-23, when all three models
 * previously listed here had been withdrawn. The last entry is OpenRouter's own
 * router over whatever is free at the time, so the chain still has somewhere to
 * go after the named ones disappear.
 *
 * All of these can reason, and are called with reasoning off: left on, it is
 * billed against `maxOutputTokens` and used all of it before writing an answer.
 */
export const OPENROUTER_FREE_MODELS = [
  "nvidia/nemotron-3.5-super-vl:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-lightning:free",
  "openrouter/free",
] as const;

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
   * resume roast from spending everything before an interview is practised.
   */
  dailyShare: number;
};

export const FEATURE_CONFIG: Record<AiFeature, FeatureConfig> = {
  INDUSTRY_INSIGHTS: { tier: "large", maxOutputTokens: 1_500, temperature: 0.2, dailyShare: 0.2 },
  RESUME_ROAST: { tier: "large", maxOutputTokens: 2_000, temperature: 0.4, dailyShare: 0.3 },
  QUIZ_GENERATE: { tier: "large", maxOutputTokens: 3_000, temperature: 0.7, dailyShare: 0.3 },
  QUIZ_FEEDBACK: { tier: "fast", maxOutputTokens: 500, temperature: 0.4, dailyShare: 0.15 },
  JOB_MATCH: { tier: "fast", maxOutputTokens: 600, temperature: 0.1, dailyShare: 0.25 },
  LEARNING_PLAN: { tier: "balanced", maxOutputTokens: 1_500, temperature: 0.4, dailyShare: 0.25 },
  CHAT: { tier: "large", maxOutputTokens: 1_500, temperature: 0.6, dailyShare: 0.4 },
  EMBEDDING: { tier: "fast", maxOutputTokens: 0, temperature: 0, dailyShare: 0.3 },
  /**
   * One interview turn: grade the answer just given, then ask the next
   * question. `large` because a follow-up that ignores what the candidate
   * actually said is the whole failure mode of a mock interview, and the 8B
   * models do exactly that. Output is small — a question and a short note.
   */
  INTERVIEW_TURN: { tier: "large", maxOutputTokens: 700, temperature: 0.6, dailyShare: 0.35 },
  /** The end-of-session write-up: one call, over the whole transcript. */
  INTERVIEW_REPORT: { tier: "large", maxOutputTokens: 1_200, temperature: 0.3, dailyShare: 0.2 },
  /**
   * Audio features. `tier` and `temperature` are meaningless for these — they
   * never resolve a language model — but FEATURE_CONFIG is the one place the
   * per-feature daily share lives, and that is what they are here for.
   *
   * Transcription gets the larger share of the two: every answer needs one,
   * and a session cannot continue without it, whereas speech is optional and
   * the UI has a mute button.
   */
  TRANSCRIBE: { tier: "fast", maxOutputTokens: 0, temperature: 0, dailyShare: 0.3 },
  SPEAK: { tier: "fast", maxOutputTokens: 0, temperature: 0, dailyShare: 0.2 },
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
