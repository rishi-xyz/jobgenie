import "server-only";

import {
  generateText,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  Output,
  TypeValidationError,
  type LanguageModel,
} from "ai";
import type { z } from "zod";

import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import {
  AiError,
  AiTimeoutError,
  InvalidOutputError,
  isKeyRejected,
  isOutOfCredit,
  KeyRejectedError,
  NoProviderError,
  OutputBlockedError,
  OwnKeyRequiredError,
  ProviderError,
} from "@/server/ai/errors";
import { checkInput, checkOutput } from "@/server/ai/guardrails";
import { touchProviderKey } from "@/server/ai/keys";
import { AI_MAX_RETRIES, AI_TIMEOUT_MS, type AiFeature } from "@/server/ai/models";
import { resolveModel, type ResolvedModel } from "@/server/ai/providers";
import { estimateTokens, reconcile, refund, reserve } from "@/server/ai/quota";

const logger = log("ai");

/**
 * The AI gateway: the single path every generation takes.
 *
 * Order is fixed and each step exists because its absence caused a real bug:
 *
 *   resolve model   -> replaces 4 module-scope Gemini clients
 *   reserve quota   -> there was no quota at all
 *   check input     -> raw interpolation of attacker-controlled text
 *   generateText + Output.object -> replaces bare JSON.parse on fenced model output
 *   validate (Zod)  -> replaces spreading unvalidated output into prisma.upsert
 *   check output    -> nothing checked what came back
 *   reconcile       -> estimate replaced with the provider's real usage
 *   log             -> no record of any AI call ever existed
 *
 * The quota is refunded on every failure path. Without that, a provider
 * outage would quietly consume a user's daily allowance.
 */

export type RunOptions<S extends z.ZodType> = {
  userId: string;
  feature: AiFeature;
  schema: S;
  system: string;
  prompt: string;
  schemaName?: string;
  schemaDescription?: string;
  /** Run moderation on input and output for this call. */
  moderate?: boolean;
  /** Refuse to run on the shared allowance. For calls too large for it. */
  ownKeyOnly?: boolean;
};

export type RunResult<T> = {
  object: T;
  provider: string;
  model: string;
  byok: boolean;
  tokensUsed: number;
};

export async function runStructured<S extends z.ZodType>(
  options: RunOptions<S>,
): Promise<RunResult<z.infer<S>>> {
  const started = Date.now();

  const chain = await resolveModel(options.userId, options.feature);
  if (chain.length === 0) {
    await logAiRequest({
      userId: options.userId,
      feature: options.feature,
      provider: "WORKERS_AI",
      model: "none",
      byok: false,
      errorCode: "NO_PROVIDER",
      latencyMs: Date.now() - started,
    });
    throw new NoProviderError("No AI provider is configured");
  }

  // The chain's first leg decides whether this call is billed to the user's own
  // key. A fallback never downgrades BYOK to the shared tier mid-request, so
  // the quota decision stays valid for the whole call.
  const primary = chain[0];
  if (options.ownKeyOnly && !primary.byok) throw new OwnKeyRequiredError("No key of their own");
  const fullPrompt = `${options.system}\n\n${options.prompt}`;
  const estimated = estimateTokens(fullPrompt, primary.maxOutputTokens);

  const quota = await reserve({
    userId: options.userId,
    feature: options.feature,
    estimatedTokens: estimated,
    byok: primary.byok,
  });

  let reserved = quota.reserved;

  try {
    // --- input guardrails ------------------------------------------------
    const inputCheck = await checkInput(options.prompt, { moderate: options.moderate });
    if (inputCheck.injectionLabels.length > 0) {
      // Not a block: the text is already delimited as data, and refusing a
      // real job posting would be worse. Recorded so the rate is visible.
      logger.warn(
        { feature: options.feature, labels: inputCheck.injectionLabels },
        "possible prompt injection in input",
      );
    }

    // --- generation, walking the fallback chain ---------------------------
    const attempts: { provider: string; model: string; error: string }[] = [];
    let outOfCredit = false;
    let keyRejected = false;

    for (const leg of chain) {
      // Only legs matching the quota decision are eligible, so a BYOK call
      // cannot silently fall back onto the shared allowance it never reserved.
      if (leg.byok !== primary.byok) continue;
      if (leg.onlyWithoutCredit && !outOfCredit) continue;

      try {
        const result = await callProvider(leg, options);

        // --- output guardrails -------------------------------------------
        const serialised = JSON.stringify(result.object);
        const outputCheck = await checkOutput(serialised, { moderate: options.moderate });
        if (!outputCheck.safe) {
          attempts.push({
            provider: leg.provider,
            model: leg.modelId,
            error: outputCheck.reason ?? "output blocked",
          });
          // Try the next provider: a single bad generation is usually
          // transient, and a hard block here would be a dead end.
          continue;
        }

        const promptTokens = result.usage.inputTokens ?? estimated - leg.maxOutputTokens;
        const completionTokens = result.usage.outputTokens ?? 0;

        await reconcile({
          userId: options.userId,
          feature: options.feature,
          provider: leg.provider,
          model: leg.modelId,
          byok: leg.byok,
          reserved,
          promptTokens,
          completionTokens,
        });
        // Reconciled, so the finally block must not refund it again.
        reserved = 0;

        if (leg.byok) await touchProviderKey(options.userId, leg.provider);

        await logAiRequest({
          userId: options.userId,
          feature: options.feature,
          provider: leg.provider,
          model: leg.modelId,
          byok: leg.byok,
          latencyMs: Date.now() - started,
          inputTokens: promptTokens,
          outputTokens: completionTokens,
          moderationFlags:
            inputCheck.injectionLabels.length > 0
              ? { injection: inputCheck.injectionLabels }
              : undefined,
        });

        return {
          object: result.object,
          provider: leg.provider,
          model: leg.modelId,
          byok: leg.byok,
          tokensUsed: promptTokens + completionTokens,
        };
      } catch (error) {
        // A schema failure is the model's fault, not the provider's, so the
        // next leg gets a chance at it too.
        const message = error instanceof Error ? error.message : String(error);
        if (leg.byok && isOutOfCredit(error)) outOfCredit = true;
        if (leg.byok && isKeyRejected(error)) keyRejected = true;
        attempts.push({ provider: leg.provider, model: leg.modelId, error: message });
        logger.warn(
          { provider: leg.provider, model: leg.modelId, err: message },
          "provider leg failed, trying next",
        );
      }
    }

    // Every leg failed.
    const lastError = attempts.at(-1)?.error ?? "unknown";
    // Waiting will not fix this one, and only its owner can. Logged below.
    if (keyRejected) throw new KeyRejectedError(`Key rejected: ${lastError}`);
    await logAiRequest({
      userId: options.userId,
      feature: options.feature,
      provider: primary.provider,
      model: primary.modelId,
      byok: primary.byok,
      errorCode: "PROVIDER_ERROR",
      latencyMs: Date.now() - started,
    });
    throw new ProviderError(
      `All ${attempts.length} provider attempts failed: ${lastError}`,
      attempts,
      outOfCredit,
    );
  } catch (error) {
    if (error instanceof AiError && error.code !== "PROVIDER_ERROR") {
      await logAiRequest({
        userId: options.userId,
        feature: options.feature,
        provider: primary.provider,
        model: primary.modelId,
        byok: primary.byok,
        blocked: error.code === "INPUT_BLOCKED" || error.code === "OUTPUT_BLOCKED",
        blockReason: error.message,
        errorCode: error.code,
        latencyMs: Date.now() - started,
      });
    }
    throw error;
  } finally {
    // Nothing was spent if we never reconciled, so give it back.
    if (reserved > 0) await refund(options.userId, reserved);
  }
}

/**
 * The repair the shared tier needs. Smaller models wrap JSON in markdown fences
 * even when asked not to, or talk around it; the old code stripped fences with
 * `.replace(/```(?:json)?/g, "")` at every call site. Returns null when there
 * is nothing that looks like an object to recover.
 */
function extractJson(text: string): string | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) return fenced[1].trim();

  // Otherwise take the outermost JSON object, dropping any prose the model
  // added either side of it.
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) return text.slice(start, end + 1);

  return null;
}

/**
 * One provider call, with a timeout and bounded retries.
 *
 * `Output.object` validates against the Zod schema itself, which is what makes
 * `JSON.parse` and the hand-rolled shape-checking in the old action files
 * unnecessary. It was `generateObject` until AI SDK 6 deprecated it in favour
 * of `generateText` with an `output`.
 *
 * That swap loses one thing: `generateText` has no `repairText` hook, and
 * `Output.object` parses strictly. So the repair happens here instead. A
 * strict parse that fails throws NoObjectGeneratedError carrying the raw text
 * and the call's usage; the text is repaired, checked against the same schema,
 * and returned with that usage, so a fenced answer costs no second call.
 *
 * @internal Exported for tests/unit/ai-call-provider.test.ts.
 */
export async function callProvider<S extends z.ZodType>(
  leg: ResolvedModel,
  options: RunOptions<S>,
): Promise<{ object: z.infer<S>; usage: { inputTokens?: number; outputTokens?: number } }> {
  const signal = AbortSignal.timeout(AI_TIMEOUT_MS);

  try {
    const result = await generateText({
      model: leg.model as LanguageModel,
      output: Output.object({
        schema: options.schema,
        name: options.schemaName,
        description: options.schemaDescription,
      }),
      instructions: options.system,
      prompt: options.prompt,
      maxOutputTokens: leg.maxOutputTokens,
      temperature: leg.temperature,
      maxRetries: AI_MAX_RETRIES,
      abortSignal: signal,
    });

    /**
     * The output's type comes through the SDK's own schema inference, which
     * TypeScript will not reduce to `z.infer<S>` for a generic `S`. The runtime
     * value is exactly the schema's output — the SDK validated it against
     * `options.schema` before returning — so the narrowing is sound even though
     * the compiler cannot see it.
     */
    return { object: result.output as z.infer<S>, usage: result.usage };
  } catch (error) {
    if (signal.aborted) throw new AiTimeoutError(AI_TIMEOUT_MS);

    if (NoObjectGeneratedError.isInstance(error)) {
      const repaired = error.text ? extractJson(error.text) : null;
      if (repaired !== null) {
        let value: unknown;
        try {
          value = JSON.parse(repaired);
        } catch {
          value = undefined;
        }
        const parsed = options.schema.safeParse(value);
        if (parsed.success) {
          return { object: parsed.data as z.infer<S>, usage: error.usage ?? {} };
        }
      }
    }

    // The SDK's validation failure gets a typed error so callers can tell
    // "bad output" from "provider down".
    if (
      NoObjectGeneratedError.isInstance(error) ||
      NoOutputGeneratedError.isInstance(error) ||
      TypeValidationError.isInstance(error)
    ) {
      throw new InvalidOutputError(error instanceof Error ? error.message : error, {
        cause: error,
      });
    }
    throw error;
  }
}

/**
 * Appends to AiRequestLog. Deliberately swallows its own errors: losing an
 * audit row must never fail the user's request.
 *
 * Exported because the audio gateway in ./speech.ts writes to the same audit
 * trail. A second implementation there would be a second place for the columns
 * to drift from the ones a transcription actually fills in.
 */
export async function logAiRequest(entry: {
  userId: string;
  feature: AiFeature;
  provider: ResolvedModel["provider"];
  model: string;
  byok: boolean;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  blocked?: boolean;
  blockReason?: string;
  errorCode?: string;
  moderationFlags?: unknown;
}): Promise<void> {
  try {
    await client.aiRequestLog.create({
      data: {
        userId: entry.userId,
        feature: entry.feature,
        provider: entry.provider,
        model: entry.model,
        byok: entry.byok,
        latencyMs: entry.latencyMs ?? null,
        inputTokens: entry.inputTokens ?? null,
        outputTokens: entry.outputTokens ?? null,
        blocked: entry.blocked ?? false,
        blockReason: entry.blockReason ?? null,
        errorCode: entry.errorCode ?? null,
        moderationFlags: (entry.moderationFlags ?? null) as never,
      },
    });
  } catch (error) {
    logger.error(
      { err: error instanceof Error ? error.message : "unknown" },
      "failed to write AiRequestLog",
    );
  }
}

export { OutputBlockedError };
