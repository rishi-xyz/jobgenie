import "server-only";

import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type {
  EmbeddingModel,
  LanguageModel,
  RerankingModel,
  SpeechModel,
  TranscriptionModel,
} from "ai";
import { createWorkersAI } from "workers-ai-provider";

import { env } from "@/env";
import type { AiFeature, AiProvider } from "@/generated/prisma/enums";
import { getDecryptedKey } from "@/server/ai/keys";
import {
  EMBEDDING_BATCH_SIZE,
  FEATURE_CONFIG,
  OPENROUTER_BYOK_DEFAULT,
  OPENROUTER_FREE_MODELS,
  WORKERS_AI_EMBEDDING_MODEL,
  WORKERS_AI_MODELS,
  WORKERS_AI_RERANK_MODEL,
  WORKERS_AI_SPEECH_MODEL,
  WORKERS_AI_TRANSCRIBE_MODELS,
  type ModelSpec,
} from "@/server/ai/models";

/**
 * The provider registry.
 *
 * Replaces four module-scope `new GoogleGenerativeAI(env.GEMINI_API_KEY)`
 * constructions — one per action file — each of which ran at import time and
 * therefore made Gemini a hard startup requirement for pages that never
 * called it.
 *
 * `resolveModel()` returns an ordered **chain**, not a single model. The
 * gateway walks it until one leg succeeds. Order is always:
 *
 *   1. the user's own key (BYOK) — metered but never capped
 *   2. Cloudflare Workers AI — the shared free tier
 *   3. OpenRouter free models — the shared fallback
 *
 * BYOK comes first because it is both better (full catalogue) and free for us,
 * and because a user who supplied a key should not be competing for the
 * account-wide 10,000 neuron/day allowance.
 */

export type ResolvedModel = ModelSpec & {
  model: LanguageModel;
  /** True when the user's own credentials pay for this call. */
  byok: boolean;
};

/**
 * Providers are constructed per resolve rather than cached at module scope.
 * A BYOK model is per-user by definition, and the shared ones are cheap
 * object wrappers around fetch — there is no connection to pool.
 */
function workersAiProvider() {
  if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_API_TOKEN) return null;
  return createWorkersAI({
    accountId: env.CLOUDFLARE_ACCOUNT_ID,
    apiKey: env.CLOUDFLARE_API_TOKEN,
  });
}

function openRouterProvider(apiKey: string) {
  return createOpenRouter({
    apiKey,
    headers: {
      // OpenRouter uses these for attribution on free models and asks that
      // apps identify themselves.
      "HTTP-Referer": env.BETTER_AUTH_URL,
      "X-Title": "JobGenie",
    },
  });
}

/**
 * Builds the BYOK leg, if the user has a usable key for a provider we support.
 * Tried in preference order; the first key found wins.
 */
async function resolveByok(userId: string, feature: AiFeature): Promise<ResolvedModel | null> {
  const config = FEATURE_CONFIG[feature];

  // OpenRouter first: one key reaches the widest catalogue.
  const openRouterKey = await getDecryptedKey(userId, "OPENROUTER");
  if (openRouterKey) {
    const modelId = await preferredModelId(userId, "OPENROUTER", feature, OPENROUTER_BYOK_DEFAULT);
    return {
      provider: "OPENROUTER",
      modelId,
      model: openRouterProvider(openRouterKey)(modelId),
      maxOutputTokens: config.maxOutputTokens,
      temperature: config.temperature,
      byok: true,
    };
  }

  const googleKey = await getDecryptedKey(userId, "GOOGLE");
  if (googleKey) {
    const modelId = await preferredModelId(userId, "GOOGLE", feature, "gemini-2.5-flash");
    // Google's OpenAI-compatible endpoint is used rather than @ai-sdk/google,
    // so BYOK needs no extra provider package.
    const google = createOpenAICompatible({
      name: "google",
      baseURL: "https://generativelanguage.googleapis.com/v1beta/openai",
      apiKey: googleKey,
    });
    return {
      provider: "GOOGLE",
      modelId,
      model: google(modelId),
      maxOutputTokens: config.maxOutputTokens,
      temperature: config.temperature,
      byok: true,
    };
  }

  const openAiKey = await getDecryptedKey(userId, "OPENAI_COMPATIBLE");
  if (openAiKey) {
    const modelId = await preferredModelId(userId, "OPENAI_COMPATIBLE", feature, "gpt-5-mini");
    const openai = createOpenAICompatible({
      name: "openai",
      baseURL: "https://api.openai.com/v1",
      apiKey: openAiKey,
    });
    return {
      provider: "OPENAI_COMPATIBLE",
      modelId,
      model: openai(modelId),
      maxOutputTokens: config.maxOutputTokens,
      temperature: config.temperature,
      byok: true,
    };
  }

  return null;
}

/**
 * Honours a per-feature model override from UserProviderKey.modelPreferences,
 * e.g. `{ "COVER_LETTER": "anthropic/claude-opus-4.5" }`, falling back to the
 * provider's default. Shaped as Json in the schema because the valid model ids
 * are the provider's business, not ours.
 */
async function preferredModelId(
  userId: string,
  provider: AiProvider,
  feature: AiFeature,
  fallback: string,
): Promise<string> {
  const { client } = await import("@/lib/prisma");
  const row = await client.userProviderKey.findUnique({
    where: { userId_provider: { userId, provider } },
    select: { modelPreferences: true },
  });

  const prefs = row?.modelPreferences;
  if (prefs && typeof prefs === "object" && !Array.isArray(prefs)) {
    const chosen = (prefs as Record<string, unknown>)[feature];
    if (typeof chosen === "string" && chosen.trim()) return chosen.trim();
  }
  return fallback;
}

/** The shared free tier: Workers AI, then OpenRouter's free models. */
function resolveShared(feature: AiFeature): ResolvedModel[] {
  const config = FEATURE_CONFIG[feature];
  const chain: ResolvedModel[] = [];

  const workersAi = workersAiProvider();
  if (workersAi) {
    const modelId = WORKERS_AI_MODELS[config.tier];
    chain.push({
      provider: "WORKERS_AI",
      modelId,
      model: workersAi(modelId),
      maxOutputTokens: config.maxOutputTokens,
      temperature: config.temperature,
      byok: false,
    });
  }

  if (env.OPENROUTER_API_KEY) {
    const openRouter = openRouterProvider(env.OPENROUTER_API_KEY);
    // Two free models, because any single one can be withdrawn or rate
    // limited without notice.
    const modelIds =
      config.tier === "fast"
        ? [OPENROUTER_FREE_MODELS.small, OPENROUTER_FREE_MODELS.balanced]
        : [OPENROUTER_FREE_MODELS.balanced, OPENROUTER_FREE_MODELS.reasoning];

    for (const modelId of modelIds) {
      chain.push({
        provider: "OPENROUTER",
        modelId,
        model: openRouter(modelId),
        maxOutputTokens: config.maxOutputTokens,
        temperature: config.temperature,
        byok: false,
      });
    }
  }

  return chain;
}

/**
 * Resolves the full fallback chain for one user and feature.
 *
 * An empty array is a legitimate result — it means nothing is configured — and
 * the gateway turns that into a `NoProviderError` the UI renders as "add your
 * own key", rather than a crash at import time the way the old
 * `new GoogleGenerativeAI(env.GEMINI_API_KEY!)` did.
 */
export async function resolveModel(userId: string, feature: AiFeature): Promise<ResolvedModel[]> {
  const chain: ResolvedModel[] = [];

  const byok = await resolveByok(userId, feature);
  if (byok) chain.push(byok);

  chain.push(...resolveShared(feature));
  return chain;
}

/** Whether any shared provider is configured at all; used by /api/health. */
export function sharedProvidersConfigured(): { workersAi: boolean; openRouter: boolean } {
  return {
    workersAi: Boolean(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN),
    openRouter: Boolean(env.OPENROUTER_API_KEY),
  };
}

/**
 * The embedding model (task 4.1).
 *
 * Workers AI only, and deliberately without a fallback chain: `chunk.embedding`
 * is `vector(1024)` and the HNSW index is built on it, so a second provider
 * with a different output width could not be stored, and one with the same
 * width would still place its vectors in a different space — silently poisoning
 * every similarity comparison in the index. Changing this model means a
 * migration and a full re-index, which is why it is pinned in one place.
 *
 * `maxEmbeddingsPerCall` is set explicitly because the provider's default
 * (3,000) is far above what the Workers AI REST endpoint accepts.
 */
export function resolveEmbeddingModel(): EmbeddingModel | null {
  const workersAi = workersAiProvider();
  if (!workersAi) return null;
  return workersAi.textEmbeddingModel(WORKERS_AI_EMBEDDING_MODEL, {
    maxEmbeddingsPerCall: EMBEDDING_BATCH_SIZE,
  });
}

/**
 * The reranker (task 4.2), a cross-encoder that scores query and passage
 * together rather than comparing two independent vectors.
 *
 * Optional by design: it is a second model call on the same account-wide
 * neuron budget as the generation the retrieval feeds, so retrieval works
 * without it and callers opt in per query.
 */
export function resolveRerankModel(): RerankingModel | null {
  const workersAi = workersAiProvider();
  if (!workersAi) return null;
  return workersAi.rerankingModel(WORKERS_AI_RERANK_MODEL);
}

/**
 * Speech-to-text, as an ordered chain (task: spoken interviews).
 *
 * Workers AI only. There is no BYOK leg and no OpenRouter leg because neither
 * route offers transcription: OpenRouter is text-only, and a user's OpenAI key
 * would reach Whisper but a user's OpenRouter or Google key would not, so
 * "BYOK removes the cap" could not be honoured consistently for audio. Audio
 * is therefore always metered against the shared allowance, which the UI says
 * out loud.
 */
export type ResolvedTranscriptionModel = {
  model: TranscriptionModel;
  /**
   * Carried alongside the model because `TranscriptionModel` is a union with
   * `string` and so has no `modelId` to read back, and the audit trail and the
   * usage ledger both need to record which model actually answered.
   */
  modelId: string;
};

export function resolveTranscriptionModels(): ResolvedTranscriptionModel[] {
  const workersAi = workersAiProvider();
  if (!workersAi) return [];
  return WORKERS_AI_TRANSCRIBE_MODELS.map((modelId) => ({
    model: workersAi.transcriptionModel(modelId),
    modelId,
  }));
}

/** Text-to-speech for the interviewer's questions. Workers AI only. */
export function resolveSpeechModel(): SpeechModel | null {
  const workersAi = workersAiProvider();
  if (!workersAi) return null;
  return workersAi.speechModel(WORKERS_AI_SPEECH_MODEL);
}
