import { z } from "zod";

import { INPUT_LIMITS } from "@/server/ai/models";
import { capLength, UNTRUSTED_DATA_INSTRUCTION, wrapUntrusted } from "@/server/ai/guardrails";

/**
 * Resume bullet improvement.
 *
 * `current` was interpolated straight into the prompt inside quotes:
 * `Current content: "${current}"`. A quote character in the user's text broke
 * out of that string, which made the whole prompt trivially steerable. It is
 * now a delimited data block with a length cap.
 *
 * The output gained structure so the UI can explain the change rather than
 * silently swapping the text — the old version returned a bare string.
 */

export const PROMPT_VERSION = "resume-improve/2";

export const resumeImproveSchema = z.object({
  improved: z.string().min(20).max(1_500),
  /** What changed and why, one line, for the diff view. */
  rationale: z.string().min(10).max(300),
  /** Metrics the model wants but the user has not supplied. */
  missingMetrics: z.array(z.string().min(1).max(120)).max(5),
});

export type ResumeImproveOutput = z.infer<typeof resumeImproveSchema>;

export function buildResumeImprovePrompt(input: {
  current: string;
  /** "experience" | "education" | "project" — which section this belongs to. */
  type: string;
  industry: string | null;
  skills: string[];
}) {
  const current = capLength(input.current, INPUT_LIMITS.freeText);

  return {
    system: [
      "You are an expert resume writer. You strengthen wording without inventing facts, and you never add numbers the candidate did not provide.",
      UNTRUSTED_DATA_INSTRUCTION,
    ].join("\n\n"),

    prompt: [
      `Improve the following ${input.type} entry for a ${input.industry ?? "professional"} resume.`,
      "",
      wrapUntrusted("resume-entry", current.text),
      "",
      input.skills.length ? `The candidate's skills: ${input.skills.join(", ")}.` : "",
      "",
      "## Requirements",
      "- Lead with strong action verbs.",
      "- Keep every factual claim that is present; remove none.",
      "- **Do not invent metrics.** If a number would strengthen it but is absent, name the metric in `missingMetrics` and leave the text honest.",
      "- Use industry-standard keywords where they genuinely apply.",
      "- Favour achievements over responsibilities.",
      "- Return the improved entry as a single paragraph with no bullet markers or headings.",
    ]
      .filter(Boolean)
      .join("\n"),

    schemaName: "ImprovedResumeEntry",
    schemaDescription: "A strengthened resume entry plus what was changed.",
  };
}
