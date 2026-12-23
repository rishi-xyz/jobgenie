import { AiError, type AiErrorCode } from "@/server/ai/errors";
import { log } from "@/lib/logger";

const logger = log("ai-result");

/**
 * The result type every AI-backed server action returns.
 *
 * Throwing from a server action does **not** get the message to the user: in
 * production Next.js replaces an uncaught server-action error with a generic
 * string plus a digest, logging the real one server-side only. So all the
 * typed errors in `errors.ts` — "you have used 48,000 of 50,000 tokens today,
 * it resets at 00:00 UTC, add your own key to remove the cap" — would arrive
 * at the client as "An unexpected response was received from the server".
 *
 * Returning the failure as data instead keeps the useful message, and keeps
 * the distinction between the cases the UI should handle differently (quota,
 * no provider, blocked input) and a genuine bug.
 */
export type AiActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      /** Null for an unexpected error, so the UI can tell the two apart. */
      code: AiErrorCode | null;
      /** Safe to render verbatim. */
      message: string;
      /** True when adding a BYOK key would fix it — drives the upsell. */
      byokWouldHelp: boolean;
    };

/** Codes that a user's own API key resolves. */
const BYOK_FIXES: ReadonlySet<AiErrorCode> = new Set<AiErrorCode>([
  "QUOTA_EXCEEDED",
  "NO_PROVIDER",
  "OWN_KEY_REQUIRED",
  "KEY_REJECTED",
]);

/**
 * Runs an AI operation and converts any failure into a typed result.
 *
 * Unexpected errors are logged in full server-side but surfaced as a generic
 * message: a raw provider error can carry a URL with a key in the query
 * string, so it must never be echoed to the client.
 */
export async function aiResult<T>(operation: () => Promise<T>): Promise<AiActionResult<T>> {
  try {
    return { ok: true, data: await operation() };
  } catch (error) {
    if (error instanceof AiError) {
      logger.info({ code: error.code }, "AI operation failed with a handled error");
      return {
        ok: false,
        code: error.code,
        message: error.userMessage,
        byokWouldHelp: BYOK_FIXES.has(error.code),
      };
    }

    logger.error(
      { err: error instanceof Error ? error.stack : String(error) },
      "AI operation failed unexpectedly",
    );
    return {
      ok: false,
      code: null,
      message: "Something went wrong generating that. Please try again.",
      byokWouldHelp: false,
    };
  }
}
