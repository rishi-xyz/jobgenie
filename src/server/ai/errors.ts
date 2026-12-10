/**
 * Typed failures for the AI gateway.
 *
 * The old code threw bare `Error("Failed to generate cover letter")` (or let a
 * `JSON.parse` SyntaxError escape) and every caller re-wrapped it in another
 * generic message. The UI therefore could not tell "you are out of tokens for
 * today" from "the model returned nonsense" from "the provider is down", and
 * rendered all three as the same toast — or as an unstyled error screen.
 *
 * Each class below maps to a distinct thing the user can do about it. `code` is
 * what gets persisted to AiRequestLog.errorCode, so failures stay queryable.
 */

export type AiErrorCode =
  | "QUOTA_EXCEEDED"
  | "NO_PROVIDER"
  | "INPUT_BLOCKED"
  | "OUTPUT_BLOCKED"
  | "INVALID_OUTPUT"
  | "PROVIDER_ERROR"
  | "TIMEOUT"
  | "INVALID_KEY"
  | "EMBEDDING_FAILED"
  | "SPEECH_FAILED";

export abstract class AiError extends Error {
  abstract readonly code: AiErrorCode;
  /** Safe to show a user verbatim. */
  abstract readonly userMessage: string;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

/**
 * The daily token allowance is spent. Carries the numbers the UI needs to
 * render an honest "resets at midnight UTC, or add your own key" prompt
 * instead of a stack trace.
 */
export class QuotaExceededError extends AiError {
  readonly code = "QUOTA_EXCEEDED" as const;

  constructor(
    readonly detail: {
      used: number;
      limit: number;
      requested: number;
      resetsAt: Date;
      /** Set when a per-feature sub-limit tripped rather than the daily total. */
      feature?: string;
    },
  ) {
    super(
      `Quota exceeded: ${detail.used}/${detail.limit} tokens used, ${detail.requested} requested`,
    );
  }

  get userMessage() {
    const { used, limit, resetsAt, feature } = this.detail;
    const when = resetsAt.toISOString().replace("T", " ").slice(0, 16);
    return feature
      ? `You have used today's allowance for this feature. It resets at ${when} UTC. Adding your own API key removes the cap.`
      : `You have used ${used.toLocaleString()} of ${limit.toLocaleString()} tokens today. Your allowance resets at ${when} UTC. Adding your own API key removes the cap.`;
  }
}

/** Nothing is configured or reachable that can serve this feature. */
export class NoProviderError extends AiError {
  readonly code = "NO_PROVIDER" as const;
  readonly userMessage =
    "No AI provider is available right now. Add your own API key in Settings to continue.";
}

/** Input tripped a guardrail: moderation, or a length cap. */
export class InputBlockedError extends AiError {
  readonly code = "INPUT_BLOCKED" as const;

  constructor(
    readonly reason: string,
    readonly flags?: unknown,
  ) {
    super(`Input blocked: ${reason}`);
  }

  get userMessage() {
    return `That request was not sent: ${this.reason}`;
  }
}

/** Output tripped a guardrail. Never shown to the user. */
export class OutputBlockedError extends AiError {
  readonly code = "OUTPUT_BLOCKED" as const;
  readonly userMessage = "The generated result was withheld by a safety check. Please try again.";

  constructor(
    readonly reason: string,
    readonly flags?: unknown,
  ) {
    super(`Output blocked: ${reason}`);
  }
}

/**
 * The model's output failed its Zod schema after every retry.
 *
 * This is the failure mode the old `JSON.parse(text.replace(/```(?:json)?\n?/g, ""))`
 * turned into a 500 — or worse, passed an extra key straight into
 * `prisma.upsert` and crashed the query.
 */
export class InvalidOutputError extends AiError {
  readonly code = "INVALID_OUTPUT" as const;
  readonly userMessage = "The AI returned something unusable. Please try again.";

  constructor(
    readonly issues: unknown,
    options?: { cause?: unknown },
  ) {
    super("Model output failed schema validation", options);
  }
}

/** Every provider in the fallback chain failed. */
export class ProviderError extends AiError {
  readonly code = "PROVIDER_ERROR" as const;
  readonly userMessage = "The AI provider is unavailable right now. Please try again shortly.";

  constructor(
    message: string,
    readonly attempts: { provider: string; model: string; error: string }[] = [],
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

export class AiTimeoutError extends AiError {
  readonly code = "TIMEOUT" as const;
  readonly userMessage = "That took too long and was cancelled. Please try again.";

  constructor(readonly timeoutMs: number) {
    super(`AI call exceeded ${timeoutMs}ms`);
  }
}

/** A BYOK key failed live validation against its provider. */
export class InvalidKeyError extends AiError {
  readonly code = "INVALID_KEY" as const;

  constructor(readonly detail: string) {
    super(`Provider rejected the key: ${detail}`);
  }

  get userMessage() {
    return `That key was rejected by the provider: ${this.detail}`;
  }
}

/**
 * Embedding failed, or returned a vector the index cannot store.
 *
 * Dimension is the interesting case: `chunk.embedding` is `vector(1024)`, so a
 * model swap that changes the output width is a schema change. Postgres would
 * reject the insert with a type error from deep inside raw SQL; this catches it
 * at the boundary with a message that says what to do about it.
 */
export class EmbeddingFailedError extends AiError {
  readonly code = "EMBEDDING_FAILED" as const;
  readonly userMessage = "Search indexing is unavailable right now. Please try again shortly.";

  constructor(
    readonly reason: string,
    options?: { cause?: unknown },
  ) {
    super(`Embedding failed: ${reason}`, options);
  }
}

/**
 * Speech-to-text or text-to-speech failed.
 *
 * Separate from ProviderError because the user's recourse is different and
 * specific: a spoken interview can continue by typing, and saying so is more
 * useful than "the provider is down". Workers AI is the only provider here —
 * there is no BYOK leg for audio — so an outage is total rather than a
 * fallback away.
 */
export class SpeechFailedError extends AiError {
  readonly code = "SPEECH_FAILED" as const;

  constructor(
    readonly direction: "transcribe" | "speak",
    readonly reason: string,
    options?: { cause?: unknown },
  ) {
    super(`Speech ${direction} failed: ${reason}`, options);
  }

  get userMessage(): string {
    return this.direction === "transcribe"
      ? "Your answer could not be transcribed. You can type it instead, or try recording again."
      : "The interviewer's voice is unavailable right now. The questions are still shown as text.";
  }
}

/**
 * Normalises anything thrown inside the gateway into a message that is safe to
 * show. Importantly, a non-AiError is NOT echoed to the user: a raw provider
 * error can contain a URL with a key in the query string.
 */
export function toUserMessage(error: unknown): string {
  if (error instanceof AiError) return error.userMessage;
  return "Something went wrong generating that. Please try again.";
}

export function toErrorCode(error: unknown): AiErrorCode | null {
  return error instanceof AiError ? error.code : null;
}
