"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import type { ApplicationStage } from "@/generated/prisma/enums";
import { client } from "@/lib/prisma";
import { requireUserForAction } from "@/server/auth/require-user";
import { getApplication, type ApplicationDetail } from "@/server/applications/query";

/**
 * Writing to the tracker.
 *
 * Two rules run through all of it.
 *
 * **Every stage change writes an event.** The timeline and the funnel are both
 * derived from `ApplicationEvent`, and a stage changed without one is a gap in
 * the only record of what happened — a rejection after three interviews that
 * looks like it never got past "applied".
 *
 * **Ownership is a WHERE clause, never a check afterwards.** Every id here
 * arrives from a URL or a drag, so each query is scoped by `userId` and a miss
 * is indistinguishable from a wrong owner.
 */

const STAGES = [
  "SAVED",
  "APPLIED",
  "SCREEN",
  "INTERVIEW",
  "OFFER",
  "REJECTED",
  "WITHDRAWN",
] as const;

export const manualApplicationSchema = z.object({
  title: z.string().trim().min(1, "What is the role called?").max(300),
  company: z.string().trim().min(1, "Which company?").max(200),
  url: z
    .string()
    .trim()
    .url("That does not look like a link")
    .max(2_000)
    .or(z.literal(""))
    .optional(),
  stage: z.enum(STAGES).default("APPLIED"),
  notes: z.string().trim().max(10_000).optional(),
});

export type ManualApplicationInput = z.input<typeof manualApplicationSchema>;

function refresh(applicationId?: string) {
  revalidatePath("/applications");
  revalidatePath("/jobs");
  if (applicationId) revalidatePath(`/applications/${applicationId}`);
}

/** Moves a card, recording the transition. */
export async function moveApplication(
  applicationId: string,
  stage: ApplicationStage,
  note?: string,
): Promise<{ id: string; stage: ApplicationStage }> {
  const user = await requireUserForAction();

  const existing = await client.application.findFirst({
    where: { id: applicationId, userId: user.id },
    select: { id: true, stage: true, appliedAt: true },
  });
  if (!existing) throw new Error("That application is not in your tracker");

  // A no-op drag — dropped back in the column it came from — must not write a
  // timeline entry saying nothing happened.
  if (existing.stage === stage) return { id: existing.id, stage };

  const updated = await client.application.update({
    where: { id: existing.id },
    data: {
      stage,
      /**
       * Stamped the first time a card reaches APPLIED or beyond, and never
       * overwritten. "Applied 3 weeks ago" has to survive a later move to
       * INTERVIEW, and someone dragging a card back and forth should not keep
       * resetting the date they applied.
       */
      appliedAt: existing.appliedAt ?? (stage === "SAVED" ? null : new Date()),
      events: {
        create: { fromStage: existing.stage, toStage: stage, note: note?.trim() || null },
      },
    },
    select: { id: true, stage: true },
  });

  refresh(applicationId);
  return updated;
}

/** Adds a posting the user found somewhere else. */
export async function addManualApplication(input: ManualApplicationInput): Promise<{ id: string }> {
  const user = await requireUserForAction();
  const data = manualApplicationSchema.parse(input);

  const application = await client.application.create({
    data: {
      userId: user.id,
      // No jobId: there is no posting in the corpus behind this one, which is
      // exactly why the manual columns exist.
      manualTitle: data.title,
      manualCompany: data.company,
      manualUrl: data.url || null,
      stage: data.stage,
      appliedAt: data.stage === "SAVED" ? null : new Date(),
      notes: data.notes || null,
      events: { create: { toStage: data.stage, note: "Added by hand" } },
    },
    select: { id: true },
  });

  refresh();
  return application;
}

export const applicationDetailsSchema = z.object({
  notes: z.string().trim().max(10_000).nullish(),
  nextAction: z.string().trim().max(300).nullish(),
  /** An ISO date from a date input, or null to clear the reminder. */
  nextActionAt: z.string().trim().nullish(),
});

export type ApplicationDetailsInput = z.input<typeof applicationDetailsSchema>;

/** Notes and the next-action reminder. */
export async function updateApplicationDetails(
  applicationId: string,
  input: ApplicationDetailsInput,
): Promise<ApplicationDetail> {
  const user = await requireUserForAction();
  const data = applicationDetailsSchema.parse(input);

  const existing = await client.application.findFirst({
    where: { id: applicationId, userId: user.id },
    select: { id: true },
  });
  if (!existing) throw new Error("That application is not in your tracker");

  /**
   * A date input gives "2026-12-18" with no time, which `new Date()` reads as
   * UTC midnight — so a reminder set for today can already be in the past for
   * anyone west of London. Parsed to the end of the chosen day instead, which
   * is also what "do this by Friday" means.
   */
  const nextActionAt = data.nextActionAt ? new Date(`${data.nextActionAt}T23:59:59.999Z`) : null;
  if (data.nextActionAt && Number.isNaN(nextActionAt!.getTime())) {
    throw new Error("That date could not be read");
  }

  await client.application.update({
    where: { id: existing.id },
    data: {
      notes: data.notes?.trim() || null,
      nextAction: data.nextAction?.trim() || null,
      nextActionAt,
    },
  });

  refresh(applicationId);
  const detail = await getApplication(applicationId, user.id);
  if (!detail) throw new Error("That application is not in your tracker");
  return detail;
}

/** Adds a note to the timeline without moving the card. */
export async function addApplicationNote(
  applicationId: string,
  note: string,
): Promise<{ id: string }> {
  const user = await requireUserForAction();
  const text = note.trim();
  if (!text) throw new Error("The note is empty");

  const existing = await client.application.findFirst({
    where: { id: applicationId, userId: user.id },
    select: { id: true, stage: true },
  });
  if (!existing) throw new Error("That application is not in your tracker");

  const event = await client.applicationEvent.create({
    // `toStage` is the current stage: the row is a note, not a move, and the
    // column is not nullable. The timeline renders a note with no fromStage as
    // a comment rather than as a transition.
    data: { applicationId: existing.id, toStage: existing.stage, note: text },
    select: { id: true },
  });

  refresh(applicationId);
  return event;
}

export async function deleteApplication(applicationId: string): Promise<void> {
  const user = await requireUserForAction();

  // deleteMany, scoped: delete() on a wrong id throws a Prisma error that says
  // the record exists, which is more than a stranger should learn.
  const { count } = await client.application.deleteMany({
    where: { id: applicationId, userId: user.id },
  });
  if (count === 0) throw new Error("That application is not in your tracker");

  refresh();
}
