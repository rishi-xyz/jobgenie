import "server-only";

import type { InterviewSetupOutput } from "@/lib/schema";
import { log } from "@/lib/logger";
import type { CurrentUser } from "@/server/auth/require-user";
import {
  abandonSession,
  activeSession,
  startSession,
  type InterviewSessionView,
} from "@/server/interview/session";

const logger = log("interview-live");

/**
 * Starts an interview, from the setup form or from an uploaded resume.
 *
 * One active session at a time. Two live interviews for one user would compete
 * for the same daily allowance and the UI has nowhere to show the second, so
 * the older one is closed. Only once the new one exists: a failed start must
 * not cost someone the interview they were in.
 */
export async function beginInterview(
  user: CurrentUser,
  setup: InterviewSetupOutput,
  resume?: string,
): Promise<InterviewSessionView> {
  const existing = await activeSession(user.id);

  const session = await startSession({
    userId: user.id,
    role: setup.role,
    category: setup.category,
    difficulty: setup.difficulty,
    jobId: setup.jobId ?? null,
    plannedTurns: setup.plannedTurns,
    industry: user.profile?.industry ?? null,
    industrySlug: user.profile?.industrySlug ?? null,
    skills: user.profile?.skills ?? [],
    resume,
  });

  if (existing) {
    await abandonSession(user.id, existing.id);
    logger.info({ sessionId: existing.id }, "abandoned previous active session");
  }
  return session;
}
