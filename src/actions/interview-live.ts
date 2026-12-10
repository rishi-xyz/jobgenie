"use server";

import { revalidatePath } from "next/cache";

import { log } from "@/lib/logger";
import { interviewSetupSchema } from "@/lib/schema";
import { requireUserForAction } from "@/server/auth/require-user";
import { aiResult, type AiActionResult } from "@/server/ai/result";
import {
  abandonSession,
  activeSession,
  finishSession,
  listSessions,
  loadSession,
  startSession,
  type InterviewSessionView,
} from "@/server/interview/session";

const logger = log("interview-live");

/**
 * The spoken interview's text-shaped operations.
 *
 * Starting and finishing are server actions; answering is not. An answer
 * arrives as an audio blob, and a server action that takes one would have to
 * go through FormData encoding and the action body-size limit for something
 * that is already a plain HTTP upload — so it lives in a route handler at
 * /api/interview/answer, which also lets the client send an AbortSignal when
 * the user gives up on a slow transcription.
 */

export type InterviewSetupInput = {
  role: string;
  category: "TECHNICAL" | "BEHAVIOURAL" | "SYSTEM_DESIGN" | "ROLE_SPECIFIC";
  difficulty: "EASY" | "MEDIUM" | "HARD";
  jobId?: string | null;
  plannedTurns?: number;
};

export async function startInterview(
  input: InterviewSetupInput,
): Promise<AiActionResult<InterviewSessionView>> {
  const user = await requireUserForAction();

  // Validated server-side as well as in the form: an action is a public
  // endpoint, and `role` goes into a prompt.
  const parsed = interviewSetupSchema.safeParse(input);
  if (!parsed.success) {
    // `code: null` is the honest answer: this is not one of the AI failures
    // the UI special-cases, and no API key of the user's would fix it.
    return {
      ok: false,
      code: null,
      message: parsed.error.issues[0]?.message ?? "That setup is not valid.",
      byokWouldHelp: false,
    };
  }

  return aiResult(async () => {
    /**
     * One active session at a time. Two live interviews for one user would
     * compete for the same daily allowance and the UI has nowhere to show the
     * second, so the older one is closed rather than left to be swept an hour
     * later.
     */
    const existing = await activeSession(user.id);
    if (existing) {
      await abandonSession(user.id, existing.id);
      logger.info({ sessionId: existing.id }, "abandoned previous active session");
    }

    const session = await startSession({
      userId: user.id,
      role: parsed.data.role,
      category: parsed.data.category,
      difficulty: parsed.data.difficulty,
      jobId: parsed.data.jobId ?? null,
      plannedTurns: parsed.data.plannedTurns,
      industry: user.profile?.industry ?? null,
      industrySlug: user.profile?.industrySlug ?? null,
      skills: user.profile?.skills ?? [],
    });

    revalidatePath("/interview");
    return session;
  });
}

export async function finishInterview(
  sessionId: string,
): Promise<AiActionResult<InterviewSessionView>> {
  const user = await requireUserForAction();

  return aiResult(async () => {
    const session = await finishSession({ userId: user.id, sessionId });
    revalidatePath("/interview");
    return session;
  });
}

/**
 * Discards a session without writing a report.
 *
 * Not an `aiResult`: it makes no model call, so there is no provider failure
 * to translate, and the UI needs it to succeed even when the allowance is
 * spent — "I don't want this any more" must not be the one thing a user cannot
 * do when they have run out of tokens.
 */
export async function discardInterview(sessionId: string): Promise<void> {
  const user = await requireUserForAction();
  await abandonSession(user.id, sessionId);
  revalidatePath("/interview");
}

export async function getInterviewSession(sessionId: string): Promise<InterviewSessionView | null> {
  const user = await requireUserForAction();
  return loadSession(user.id, sessionId);
}

export async function getActiveInterview(): Promise<InterviewSessionView | null> {
  const user = await requireUserForAction();
  return activeSession(user.id);
}

export async function getInterviewHistory() {
  const user = await requireUserForAction();
  return listSessions(user.id);
}
