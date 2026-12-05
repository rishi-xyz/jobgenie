import { z } from "zod";

import { UNTRUSTED_DATA_INSTRUCTION, wrapUntrusted } from "@/server/ai/guardrails";

/**
 * Interview question generation.
 *
 * The old prompt asked for a `correctAnswer` **string** that had to match one
 * of the `options` strings exactly. When it did not — which happened whenever
 * the model reworded it slightly — the question was silently dropped by the
 * parser. Asking for `correctIndex` instead removes the whole failure class,
 * and the schema's `.refine` guarantees the index is in range before the data
 * reaches the database.
 */

export const PROMPT_VERSION = "quiz-generate/3";

export const quizQuestionSchema = z.object({
  question: z.string().min(10).max(500),
  options: z.array(z.string().min(1).max(300)).length(4),
  /** Index into `options`, not a string to be matched back. */
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(10).max(600),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]),
});

export const quizSchema = z.object({
  questions: z
    .array(quizQuestionSchema)
    .min(5)
    .max(10)
    // Belt and braces: `.length(4)` above already bounds the array, so this
    // only fires if the schema is widened later.
    .refine(
      (questions) => questions.every((q) => q.correctIndex < q.options.length),
      "correctIndex must point at an existing option",
    ),
});

export type QuizOutput = z.infer<typeof quizSchema>;
export type QuizQuestion = z.infer<typeof quizQuestionSchema>;

export function buildQuizPrompt(input: {
  industry: string | null;
  skills: string[];
  category?: "TECHNICAL" | "BEHAVIOURAL" | "SYSTEM_DESIGN" | "ROLE_SPECIFIC";
  difficulty?: "EASY" | "MEDIUM" | "HARD";
  count?: number;
  /**
   * Retrieved passages: the posting being prepared for, and what the industry
   * is currently asking about (task 4.3). Labelled `[S1]`, `[S2]` …
   */
  jobContext?: string;
}) {
  const category = input.category ?? "TECHNICAL";
  const count = input.count ?? 10;

  const focus = input.skills.length
    ? `The candidate's stated skills are: ${input.skills.join(", ")}. Weight the questions towards these.`
    : "No specific skills were supplied; cover the fundamentals of the field.";

  const categoryGuidance: Record<string, string> = {
    TECHNICAL: "Technical knowledge questions with one unambiguously correct answer.",
    BEHAVIOURAL:
      "Behavioural questions about judgement in realistic situations, where one option is clearly the best practice.",
    SYSTEM_DESIGN:
      "System and architecture trade-off questions. Each option should be plausible, with one clearly best for the stated constraints.",
    ROLE_SPECIFIC: "Questions about the day-to-day realities of the role.",
  };

  const sections = [
    `Generate exactly ${count} multiple-choice interview questions for a ${input.industry ?? "software"} professional.`,
    "",
    categoryGuidance[category],
    focus,
  ];

  if (input.jobContext) {
    sections.push(
      "",
      "## Retrieved context",
      "Real passages from the target posting and from current industry reporting. Ground the questions in the responsibilities, tools and trends they describe — not in generic textbook material.",
      wrapUntrusted("retrieved-context", input.jobContext),
    );
  }

  sections.push(
    "",
    "## Rules",
    "- Exactly 4 options per question.",
    "- `correctIndex` is the 0-based position of the correct option.",
    "- Vary which position is correct; do not always use the same index.",
    "- Distractors must be plausible, not obviously wrong.",
    "- `explanation` says why the correct option is right AND why the nearest distractor is not.",
    "- No question may be answerable purely by its own wording.",
  );

  return {
    system: [
      `You are a senior ${input.industry ?? "software"} interviewer writing a calibrated assessment.`,
      UNTRUSTED_DATA_INSTRUCTION,
    ].join("\n\n"),
    prompt: sections.join("\n"),
    schemaName: "QuizQuestions",
    schemaDescription: "A set of multiple-choice interview questions.",
  };
}

// ---------------------------------------------------------------------------
// Improvement tip
// ---------------------------------------------------------------------------

export const TIP_PROMPT_VERSION = "quiz-feedback/2";

export const improvementTipSchema = z.object({
  tip: z.string().min(20).max(400),
  /** The knowledge areas the wrong answers point at, for the learning plan. */
  focusAreas: z.array(z.string().min(1).max(60)).max(5),
});

export type ImprovementTipOutput = z.infer<typeof improvementTipSchema>;

export function buildImprovementTipPrompt(input: {
  industry: string | null;
  wrongAnswers: { question: string; correct: string; chosen: string }[];
}) {
  const summary = input.wrongAnswers
    .map(
      (answer, index) =>
        `${index + 1}. Question: ${answer.question}\n   Correct: ${answer.correct}\n   Chose: ${answer.chosen}`,
    )
    .join("\n");

  return {
    system: ["You are an encouraging interview coach.", UNTRUSTED_DATA_INSTRUCTION].join("\n\n"),

    prompt: [
      `A ${input.industry ?? "technical"} candidate answered these questions incorrectly.`,
      "",
      wrapUntrusted("wrong-answers", summary),
      "",
      "Write one improvement tip, at most two sentences.",
      "Focus on what to study next. Do not list the mistakes back. Stay encouraging.",
      "Also return the specific knowledge areas to focus on.",
    ].join("\n"),

    schemaName: "ImprovementTip",
    schemaDescription: "A short coaching tip plus the areas to study.",
  };
}

/**
 * Compile-time guard that the schema still matches the client-facing type in
 * `@/types/interview`. That type is declared separately because this module
 * imports `server-only` via the guardrails; this assertion is what keeps the
 * two definitions honest. If the schema gains or loses a field, this breaks.
 */
type AssertAssignable<A extends B, B> = [A] extends [B] ? true : never;
export type _QuizQuestionMatchesClientType = AssertAssignable<
  QuizQuestion,
  import("@/types/interview").QuizQuestion
>;
export type _ClientTypeMatchesQuizQuestion = AssertAssignable<
  import("@/types/interview").QuizQuestion,
  QuizQuestion
>;
