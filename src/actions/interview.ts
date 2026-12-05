"use server";

import { revalidatePath } from "next/cache";

import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import { requireUserForAction } from "@/server/auth/require-user";
import {
  buildImprovementTipPrompt,
  buildQuizPrompt,
  improvementTipSchema,
  quizSchema,
  type QuizQuestion,
} from "@/server/ai/prompts/quiz";
import { aiResult, type AiActionResult } from "@/server/ai/result";
import { runStructured } from "@/server/ai/run";
import { groundInterview, type Citation } from "@/server/rag/ground";

const logger = log("interview");

/**
 * One generated question as the client consumes it.
 *
 * `correctIndex` replaced `correctAnswer: string`. The old prompt asked the
 * model to repeat one of the option strings verbatim as the answer, and the
 * parser dropped any question where it did not match exactly — which happened
 * whenever the model reworded it slightly. An index cannot drift from its
 * options.
 */
export type GeneratedQuestion = QuizQuestion;

/** One graded answer, as submitted by the client. */
export type SubmittedAnswer = {
  prompt: string;
  options: string[];
  correctIndex: number;
  selectedIndex: number | null;
};

export type GeneratedQuiz = {
  questions: GeneratedQuestion[];
  /** What the set was grounded in, for the UI's source chips (task 4.4). */
  citations: Citation[];
};

export async function generateQuiz(options?: {
  category?: "TECHNICAL" | "BEHAVIOURAL" | "SYSTEM_DESIGN" | "ROLE_SPECIFIC";
  difficulty?: "EASY" | "MEDIUM" | "HARD";
  count?: number;
  /** Prepare for one specific posting. */
  jobId?: string | null;
}): Promise<AiActionResult<GeneratedQuiz>> {
  const user = await requireUserForAction();
  const profile = user.profile;

  /**
   * Retrieval (task 4.3). Without it the questions came from the model's idea
   * of the industry; with it they come from the posting being prepared for and
   * from what the field is currently reporting on.
   */
  const grounding = await groundInterview({
    userId: user.id,
    industry: profile?.industry ?? null,
    skills: profile?.skills ?? [],
    jobId: options?.jobId ?? null,
    industrySlug: profile?.industrySlug ?? null,
  });

  const { system, prompt, schemaName, schemaDescription } = buildQuizPrompt({
    industry: profile?.industry ?? null,
    skills: profile?.skills ?? [],
    category: options?.category,
    difficulty: options?.difficulty,
    count: options?.count,
    jobContext: grounding.excerpts.length ? grounding.excerpts.join("\n\n---\n\n") : undefined,
  });

  return aiResult(async () => {
    const { object } = await runStructured({
      userId: user.id,
      feature: "QUIZ_GENERATE",
      schema: quizSchema,
      system,
      prompt,
      schemaName,
      schemaDescription,
    });

    // No post-parse filtering needed: the schema already guarantees 4 options
    // and an in-range correctIndex for every question.
    return { questions: object.questions, citations: grounding.citations };
  });
}

/**
 * Persists a completed attempt.
 *
 * The old signature took `answers: string` — the client sent
 * `answers.join(",")` and this function then indexed that string by position,
 * so it stored a single character as the user's answer and recomputed
 * `isCorrect` as almost always false. Answers now arrive as structured objects
 * and the selected option is stored as an integer column.
 */
export async function saveQuizResult(answers: SubmittedAnswer[]) {
  const user = await requireUserForAction();

  const graded = answers.map((answer, position) => ({
    position,
    prompt: answer.prompt,
    options: answer.options,
    correctIndex: answer.correctIndex,
    selectedIndex: answer.selectedIndex,
    isCorrect: answer.selectedIndex === answer.correctIndex,
    explanation: null as string | null,
  }));

  const correct = graded.filter((a) => a.isCorrect).length;
  const score = graded.length === 0 ? 0 : (correct / graded.length) * 100;

  const wrong = graded.filter((a) => !a.isCorrect);
  let improvementTip: string | null = null;

  if (wrong.length > 0) {
    const { system, prompt, schemaName, schemaDescription } = buildImprovementTipPrompt({
      industry: user.profile?.industry ?? null,
      wrongAnswers: wrong.map((answer) => ({
        question: answer.prompt,
        correct: answer.options[answer.correctIndex] ?? "",
        chosen:
          answer.selectedIndex === null
            ? "(skipped)"
            : (answer.options[answer.selectedIndex] ?? ""),
      })),
    });

    try {
      const { object } = await runStructured({
        userId: user.id,
        feature: "QUIZ_FEEDBACK",
        schema: improvementTipSchema,
        system,
        prompt,
        schemaName,
        schemaDescription,
      });
      improvementTip = object.tip;
    } catch (error) {
      // A missing tip must never lose the user's attempt — including when the
      // tip is what tripped the daily quota.
      logger.warn(
        { err: error instanceof Error ? error.message : "unknown" },
        "improvement tip generation failed; saving attempt without one",
      );
      improvementTip = null;
    }
  }

  const attempt = await client.quizAttempt.create({
    data: {
      userId: user.id,
      category: "TECHNICAL",
      score,
      improvementTip,
      answers: { create: graded },
    },
    include: { answers: { orderBy: { position: "asc" } } },
  });

  revalidatePath("/interview");
  return attempt;
}

/**
 * Attempt history, newest first.
 *
 * The old version ordered ascending while StatsCards read assessments[0] and
 * labelled it "Latest Score", so it showed the user's oldest result.
 */
export async function getQuizAttempts() {
  const user = await requireUserForAction();
  return client.quizAttempt.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    include: { answers: { orderBy: { position: "asc" } } },
  });
}
