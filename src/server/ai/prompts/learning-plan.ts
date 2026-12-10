import { z } from "zod";

import { UNTRUSTED_DATA_INSTRUCTION } from "@/server/ai/guardrails";

/**
 * The rationale for a plan the code already built.
 *
 * The model is not asked what to learn, which resources to use, or how long
 * they take: those are counted from real postings and real pages, and a model
 * asked for them produces dead URLs and invented hours. It is asked for the
 * part that is genuinely judgement — why this order, and what each skill buys
 * the candidate — given the numbers as fact.
 *
 * Which means the plan survives the model being unavailable. Without a
 * rationale it is a list of real articles for real gaps in a sensible order,
 * and that is still the feature.
 */

export const PROMPT_VERSION = "learning-plan/1";

export const learningPlanSchema = z.object({
  /** Shown as the plan's name. Specific, not "Your Learning Plan". */
  title: z.string().min(8).max(70),
  /** One paragraph: why these skills, in this order. */
  rationale: z.string().min(80).max(900),
  /** One line per skill, in the order given. */
  skillNotes: z
    .array(
      z.object({
        skill: z.string().min(1).max(60),
        why: z.string().min(20).max(240),
      }),
    )
    .max(8),
});

export type LearningPlanOutput = z.infer<typeof learningPlanSchema>;

export function buildLearningPlanPrompt(input: {
  industry: string | null;
  seniority: string | null;
  targetRoles: string[];
  sampleSize: number;
  gaps: { skill: string; postings: number; items: number }[];
  covered: string[];
}) {
  const system = [
    "You explain a learning plan that has already been assembled from data. You are a direct, experienced engineer talking to a peer.",
    "",
    "## Rules",
    "- The skills, their order, and the resource counts are given to you as fact. Do not add skills, drop skills, reorder them, or suggest other resources.",
    "- Do not invent numbers. The posting counts given are the only ones that exist.",
    "- Say what each skill buys this candidate in the roles they are targeting. Avoid 'in today's fast-moving industry' filler entirely.",
    "- If a gap is small, say so plainly rather than inflating it.",
    UNTRUSTED_DATA_INSTRUCTION,
  ].join("\n");

  const prompt = [
    `This plan was built from ${input.sampleSize} job postings this candidate is currently matched against.`,
    "",
    "## The candidate",
    input.industry ? `- Industry: ${input.industry}` : "",
    input.seniority ? `- Seniority: ${input.seniority}` : "",
    input.targetRoles.length ? `- Target roles: ${input.targetRoles.join(", ")}` : "",
    input.covered.length
      ? `- Already covered by their resume or profile: ${input.covered.slice(0, 20).join(", ")}`
      : "",
    "",
    "## The gaps, in plan order (counted, not estimated)",
    ...input.gaps.map(
      (gap, index) =>
        `${index + 1}. ${gap.skill} — asked for in ${gap.postings} of ${
          input.sampleSize
        } postings; ${gap.items} resource(s) queued`,
    ),
    "",
    "## What to return",
    "- `title`: names what this plan is for, in a few words.",
    "- `rationale`: one paragraph on why this order and what it adds up to.",
    "- `skillNotes`: one line per skill above, same order, on what it buys them.",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    system,
    prompt,
    schemaName: "learning_plan",
    schemaDescription: "A title and rationale for an already-assembled learning plan.",
  };
}
