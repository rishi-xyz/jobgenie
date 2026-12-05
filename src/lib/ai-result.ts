import { toast } from "sonner";

import type { AiActionResult } from "@/server/ai/result";

/**
 * Renders an AI action's failure, consistently, from one place.
 *
 * Every AI-backed action returns `AiActionResult`, so the three call sites in
 * the app would otherwise each reinvent this — and the previous code's habit
 * was `toast.error("Failed to generate X")`, which told the user nothing about
 * whether to wait, change their input, or add a key.
 *
 * Returns the data on success and `null` on failure, so a caller reads:
 *
 *   const letter = unwrapAiResult(result);
 *   if (!letter) return;
 */
export function unwrapAiResult<T>(
  result: AiActionResult<T> | undefined,
  options: { fallback?: string } = {},
): T | null {
  if (!result) return null;
  if (result.ok) return result.data;

  if (result.byokWouldHelp) {
    // Quota exhausted or nothing configured: both are fixed by a user key, so
    // the toast carries a route to the page that does it rather than leaving
    // the user to find it.
    toast.error(result.message, {
      duration: 12_000,
      action: {
        label: "Add a key",
        onClick: () => {
          window.location.href = "/settings/models";
        },
      },
    });
  } else {
    toast.error(result.message || options.fallback || "That did not work. Please try again.");
  }

  return null;
}
