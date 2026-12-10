import "server-only";

import { generateSpeech, transcribe } from "ai";

import { log } from "@/lib/logger";
import { NoProviderError, SpeechFailedError } from "@/server/ai/errors";
import {
  AI_MAX_RETRIES,
  AI_TIMEOUT_MS,
  AUDIO_LIMITS,
  AUDIO_TOKEN_COST,
  WORKERS_AI_SPEECH_MODEL,
} from "@/server/ai/models";
import { capLength } from "@/server/ai/guardrails";
import { resolveSpeechModel, resolveTranscriptionModels } from "@/server/ai/providers";
import { reconcile, refund, reserve } from "@/server/ai/quota";
import { logAiRequest } from "@/server/ai/run";

const logger = log("speech");

/**
 * The audio gateway: every transcription and every synthesis goes through here.
 *
 * It is a sibling of `runStructured`, not a branch inside it, because audio
 * differs on three of the steps that make that function what it is: there is
 * no schema to validate against, no BYOK leg to prefer, and no usage figure
 * reported back by the provider. What it keeps is the part that matters —
 * nothing reaches a provider before the quota has been debited, and nothing
 * stays debited that was not spent.
 *
 * ## Why the charge is computed from bytes
 *
 * Workers AI bills neurons; this app's allowance is denominated in tokens. The
 * conversion in AUDIO_TOKEN_COST is a documented proxy, not a measurement.
 *
 * The *reservation* is computed from the uploaded byte length, which the
 * server measures, and never from a duration the client reports: a browser is
 * free to claim its three-minute recording lasted two seconds, and a quota
 * that trusts the client is not a quota. The *charge* is then reconciled
 * against the duration Whisper says it decoded, which is both accurate and
 * out of the client's reach.
 *
 * ## What is not here
 *
 * The transcript is untrusted text, but it is not checked here. It is checked
 * where it is used: the interview prompt wraps it in `<untrusted_data>` and
 * `runStructured` runs the input guardrail over the assembled prompt. Checking
 * it twice would mean two moderation calls on the same words, on an allowance
 * that is counted in thousands of tokens a day.
 */

export type TranscribedAnswer = {
  text: string;
  /** The model that produced it, for the audit trail and the UI's "via". */
  model: string;
  /** What this cost the allowance. */
  tokens: number;
  /** Chargeable seconds, derived from the upload's length. */
  seconds: number;
};

/**
 * Transcribes one spoken answer.
 *
 * Walks the Whisper chain: the turbo model first, plain `whisper` after, for
 * the same reason the text chain has two legs — a model can be withdrawn or
 * gated on the free plan without notice (a 403 with code 5035), and a mock
 * interview that dies mid-answer is worse than one answered by a slightly
 * weaker model.
 */
export async function transcribeAnswer(input: {
  userId: string;
  audio: Uint8Array;
  mediaType: string;
}): Promise<TranscribedAnswer> {
  const started = Date.now();
  const bytes = input.audio.byteLength;

  if (bytes === 0) {
    throw new SpeechFailedError("transcribe", "the recording was empty");
  }
  if (bytes > AUDIO_LIMITS.maxAnswerBytes) {
    // Checked before the quota is touched and before any provider call: this
    // is the cap that stops a large upload from becoming a large bill.
    throw new SpeechFailedError(
      "transcribe",
      `the recording is ${Math.round(bytes / 1024)} kB, over the ${Math.round(
        AUDIO_LIMITS.maxAnswerBytes / 1024,
      )} kB limit`,
    );
  }

  const models = resolveTranscriptionModels();
  if (models.length === 0) {
    await logAiRequest({
      userId: input.userId,
      feature: "TRANSCRIBE",
      provider: "WORKERS_AI",
      model: "none",
      byok: false,
      errorCode: "NO_PROVIDER",
      latencyMs: Date.now() - started,
    });
    throw new NoProviderError("No transcription provider is configured");
  }

  const seconds = chargeableSeconds(bytes);
  const tokens = seconds * AUDIO_TOKEN_COST.perTranscribedSecond;

  /**
   * Audio is always billed to the shared allowance — `byok: false`
   * unconditionally — because no BYOK provider here offers transcription. A
   * user with their own OpenRouter key still has a cap on audio, and the UI
   * says so rather than letting them discover it.
   */
  const quota = await reserve({
    userId: input.userId,
    feature: "TRANSCRIBE",
    estimatedTokens: tokens,
    byok: false,
  });
  let reserved = quota.reserved;

  try {
    const attempts: string[] = [];

    for (const { model, modelId } of models) {
      const signal = AbortSignal.timeout(AI_TIMEOUT_MS);
      try {
        const result = await transcribe({
          model,
          audio: input.audio,
          maxRetries: AI_MAX_RETRIES,
          abortSignal: signal,
        });

        const text = result.text.trim();
        if (!text) {
          // A silent recording is not a provider failure, and trying the
          // second model on it would spend the allowance twice to learn the
          // same thing.
          throw new SpeechFailedError("transcribe", "no speech was detected in the recording");
        }

        /**
         * Whisper reports the duration of what it actually decoded, which is
         * a better basis for the charge than the byte estimate the
         * reservation had to use — so this is a real reconciliation, not a
         * formality: the estimate is replaced and the difference refunded,
         * exactly as it is for a text generation. The byte estimate stays the
         * pre-flight number because it is the only one available before the
         * call, and it is the one a client cannot lie about.
         *
         * It is also what writes the UsageLedger row, which is where the
         * per-feature daily share is computed from. Skipping it would leave
         * TRANSCRIBE uncapped against its own share.
         */
        const actualSeconds = Math.min(
          Math.max(Math.ceil(result.durationInSeconds ?? seconds), 1),
          AUDIO_LIMITS.maxAnswerSeconds,
        );
        const actualTokens = actualSeconds * AUDIO_TOKEN_COST.perTranscribedSecond;

        await reconcile({
          userId: input.userId,
          feature: "TRANSCRIBE",
          provider: "WORKERS_AI",
          model: modelId,
          byok: false,
          reserved,
          promptTokens: actualTokens,
          completionTokens: 0,
        });
        reserved = 0;

        await logAiRequest({
          userId: input.userId,
          feature: "TRANSCRIBE",
          provider: "WORKERS_AI",
          model: modelId,
          byok: false,
          latencyMs: Date.now() - started,
          inputTokens: actualTokens,
        });

        return { text, model: modelId, tokens: actualTokens, seconds: actualSeconds };
      } catch (error) {
        if (error instanceof SpeechFailedError) throw error;

        const message = error instanceof Error ? error.message : String(error);
        attempts.push(message);
        logger.warn({ err: message }, "transcription leg failed, trying next");
      }
    }

    throw new SpeechFailedError("transcribe", attempts.at(-1) ?? "every model failed");
  } catch (error) {
    if (error instanceof SpeechFailedError || error instanceof NoProviderError) {
      await logAiRequest({
        userId: input.userId,
        feature: "TRANSCRIBE",
        provider: "WORKERS_AI",
        model: "whisper",
        byok: false,
        errorCode: error.code,
        latencyMs: Date.now() - started,
      });
    }
    throw error;
  } finally {
    if (reserved > 0) await refund(input.userId, reserved);
  }
}

export type SpokenQuestion = {
  audio: Uint8Array;
  /** e.g. `audio/mpeg`; passed straight to the response's Content-Type. */
  mediaType: string;
  model: string;
  tokens: number;
};

/**
 * Speaks one interviewer question.
 *
 * Optional by design, and the UI has a mute button: this is the one AI call in
 * the session a user can skip without losing the feature, since the question
 * is on screen as text either way. A failure here is therefore not fatal — the
 * caller renders the text and carries on.
 */
export async function speakQuestion(input: {
  userId: string;
  text: string;
}): Promise<SpokenQuestion> {
  const started = Date.now();

  const model = resolveSpeechModel();
  if (!model) throw new NoProviderError("No speech provider is configured");

  // A question longer than the cap is a prompt that has gone wrong; speaking
  // the first 700 characters of it is a better failure than synthesising an
  // essay.
  const { text, truncated } = capLength(input.text.trim(), AUDIO_LIMITS.maxSpeechChars);
  if (!text) throw new SpeechFailedError("speak", "there was nothing to say");
  if (truncated) logger.warn({ chars: input.text.length }, "question truncated before synthesis");

  const tokens = Math.max(1, Math.ceil(text.length * AUDIO_TOKEN_COST.perSpokenChar));

  const quota = await reserve({
    userId: input.userId,
    feature: "SPEAK",
    estimatedTokens: tokens,
    byok: false,
  });
  let reserved = quota.reserved;

  const signal = AbortSignal.timeout(AI_TIMEOUT_MS);
  try {
    const result = await generateSpeech({
      model,
      text,
      // MeloTTS takes a language code and exposes one speaker per language, so
      // this is the whole of the voice configuration available.
      language: "en",
      maxRetries: AI_MAX_RETRIES,
      abortSignal: signal,
    });

    // As above: no tokens move, but the ledger row is what gives SPEAK its
    // own share of the day.
    await reconcile({
      userId: input.userId,
      feature: "SPEAK",
      provider: "WORKERS_AI",
      model: WORKERS_AI_SPEECH_MODEL,
      byok: false,
      reserved,
      promptTokens: tokens,
      completionTokens: 0,
    });
    reserved = 0;

    await logAiRequest({
      userId: input.userId,
      feature: "SPEAK",
      provider: "WORKERS_AI",
      model: WORKERS_AI_SPEECH_MODEL,
      byok: false,
      latencyMs: Date.now() - started,
      inputTokens: tokens,
    });

    return {
      audio: result.audio.uint8Array,
      mediaType: result.audio.mediaType ?? "audio/mpeg",
      model: WORKERS_AI_SPEECH_MODEL,
      tokens,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await logAiRequest({
      userId: input.userId,
      feature: "SPEAK",
      provider: "WORKERS_AI",
      model: WORKERS_AI_SPEECH_MODEL,
      byok: false,
      errorCode: "SPEECH_FAILED",
      latencyMs: Date.now() - started,
    });
    throw new SpeechFailedError("speak", signal.aborted ? "the provider timed out" : message, {
      cause: error,
    });
  } finally {
    if (reserved > 0) await refund(input.userId, reserved);
  }
}

/**
 * Chargeable duration, from the upload's length alone.
 *
 * Clamped at both ends: a sub-second blob still costs one second (a thousand
 * empty uploads are not free), and nothing is charged above the ceiling the
 * byte cap already enforces.
 */
export function chargeableSeconds(bytes: number): number {
  const estimated = Math.ceil(bytes / AUDIO_TOKEN_COST.bytesPerSecond);
  return Math.min(Math.max(estimated, 1), AUDIO_LIMITS.maxAnswerSeconds);
}
