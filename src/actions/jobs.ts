"use server";

import { revalidatePath } from "next/cache";

import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import { requireUserForAction } from "@/server/auth/require-user";
import { computeMatchesForUser } from "@/server/jobs/compute";

const logger = log("jobs:actions");

/**
 * Saving a posting to the tracker.
 *
 * The kanban board and the timeline are 5.4; this is the write it needs, built
 * now because the job page's primary action is "save this", and a button that
 * waits for a later task is a button that ships broken.
 */
export async function saveJob(jobId: string): Promise<{ applicationId: string; saved: boolean }> {
  const user = await requireUserForAction();

  const job = await client.job.findUnique({ where: { id: jobId }, select: { id: true } });
  if (!job) throw new Error("That posting no longer exists");

  const existing = await client.application.findUnique({
    where: { userId_jobId: { userId: user.id, jobId } },
    select: { id: true, stage: true },
  });

  /**
   * Toggling off only removes a posting that is still merely *saved*. Once
   * someone has applied, the application carries their own history — events,
   * notes, next actions — and a second click on a bookmark icon must not be
   * able to delete that.
   */
  if (existing) {
    if (existing.stage !== "SAVED") {
      revalidatePath(`/jobs/${jobId}`);
      return { applicationId: existing.id, saved: true };
    }

    await client.application.delete({ where: { id: existing.id } });
    revalidatePath("/jobs");
    revalidatePath(`/jobs/${jobId}`);
    return { applicationId: existing.id, saved: false };
  }

  const application = await client.application.create({
    data: {
      userId: user.id,
      jobId,
      stage: "SAVED",
      // The event carries the transition, so the 5.4 timeline starts at the
      // moment the posting was saved rather than at the first stage change.
      events: { create: { toStage: "SAVED", note: "Saved from the job board" } },
    },
    select: { id: true },
  });

  revalidatePath("/jobs");
  revalidatePath(`/jobs/${jobId}`);
  return { applicationId: application.id, saved: true };
}

/**
 * Recomputes this user's matches on demand.
 *
 * The scheduled run is every six hours, which is the right cadence for a
 * corpus that changes a few hundred postings a day — but not for the minute
 * after someone finishes onboarding or rewrites their resume, when an empty or
 * stale match list is the first thing they see. Costs no model calls.
 */
export async function refreshMyMatches(): Promise<{ scored: number; topScore: number | null }> {
  const user = await requireUserForAction();

  try {
    const summary = await computeMatchesForUser(user.id);
    revalidatePath("/jobs");
    return { scored: summary.scored, topScore: summary.topScore };
  } catch (error) {
    logger.warn(
      { userId: user.id, err: error instanceof Error ? error.message : "unknown" },
      "on-demand match refresh failed",
    );
    throw new Error("Could not refresh your matches just now");
  }
}
