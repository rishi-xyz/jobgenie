import type { QuizAnswer, QuizAttempt } from "@/generated/prisma/client";

/**
 * One shared shape for a quiz attempt and its answers.
 *
 * The previous code redeclared this inline in stats-card.tsx, quiz-list.tsx,
 * performance-card.tsx and quiz.tsx (four separate variants, already drifted
 * from each other and from the database). Task 6.2 moves the remaining
 * duplicated types here too.
 */
export type QuizAttemptWithAnswers = QuizAttempt & { answers: QuizAnswer[] };

/**
 * A question as generated for the client, before the user has answered.
 *
 * Declared here rather than imported from `@/server/ai/prompts/quiz` because
 * that module pulls in `server-only`. The prompt module asserts at compile
 * time that its Zod schema still produces this shape, so the two cannot drift.
 *
 * `correctIndex` replaced `correctAnswer: string`. The old shape required the
 * model to echo one of the option strings verbatim, and the client then did
 * `options.indexOf(correctAnswer)` to get back to a position — which silently
 * returned -1 on any rewording, and would pick the wrong option outright if
 * two options happened to share text.
 */
export type QuizQuestion = {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  difficulty: "EASY" | "MEDIUM" | "HARD";
};
