import { z } from "zod";

import { UNTRUSTED_DATA_INSTRUCTION, wrapUntrusted } from "@/server/ai/guardrails";

/**
 * Industry insights.
 *
 * The old version asked for "ONLY the following JSON format without any
 * additional notes" in a template literal, then ran `JSON.parse` on the reply
 * with no try/catch and no validation, and spread the result into
 * `prisma.upsert`. Malformed output was a 500; an unexpected key was a
 * database error. The schema below is the fix: the gateway's structured
 * output validates against it, and an invalid shape becomes a typed
 * InvalidOutputError.
 *
 * The enums are the other half. `demandLevel` and `marketOutlook` were
 * free-form strings that the seed populated with the literal `"0"`.
 */

export const PROMPT_VERSION = "industry-insights/2";

export const industryInsightsSchema = z.object({
  salaryRanges: z
    .array(
      z.object({
        role: z.string().min(1).max(100),
        min: z.number().int().nonnegative(),
        max: z.number().int().nonnegative(),
        median: z.number().int().nonnegative(),
        location: z.string().max(100),
      }),
    )
    .min(3)
    .max(10),
  growthRate: z.number().min(-100).max(200),
  demandLevel: z.enum(["LOW", "MEDIUM", "HIGH"]),
  topSkills: z.array(z.string().min(1).max(60)).min(3).max(12),
  marketOutlook: z.enum(["NEGATIVE", "NEUTRAL", "POSITIVE"]),
  keyTrends: z.array(z.string().min(1).max(200)).min(3).max(10),
  recommendedSkills: z.array(z.string().min(1).max(60)).min(3).max(12),
});

export type IndustryInsightsOutput = z.infer<typeof industryInsightsSchema>;

export function buildIndustryInsightsPrompt(input: { industrySlug: string }) {
  return {
    system: [
      "You are a labour-market analyst. You produce calibrated, conservative estimates and never invent precision you do not have.",
      UNTRUSTED_DATA_INSTRUCTION,
    ].join("\n\n"),

    prompt: [
      "Analyse the current state of the industry named in the data block and return structured insights.",
      "",
      wrapUntrusted("industry-slug", input.industrySlug),
      "",
      "Requirements:",
      "- Salary figures are annual gross in USD, as whole numbers, for at least 5 common roles.",
      "- `growthRate` is a percentage, so 7.5 means 7.5% — not 0.075.",
      "- `min` <= `median` <= `max` for every salary range.",
      "- Skills and trends are specific and current; no filler such as 'communication'.",
    ].join("\n"),

    /** Guides providers that name the schema in their structured-output call. */
    schemaName: "IndustryInsights",
    schemaDescription: "Labour-market analysis for one industry specialisation.",
  };
}
