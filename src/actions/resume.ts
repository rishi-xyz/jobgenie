"use server";

import { revalidatePath } from "next/cache";

import { client } from "@/lib/prisma";
import { requireUserForAction } from "@/server/auth/require-user";
import {
  buildResumeImprovePrompt,
  resumeImproveSchema,
  type ResumeImproveOutput,
} from "@/server/ai/prompts/resume-improve";
import { aiResult, type AiActionResult } from "@/server/ai/result";
import { runStructured } from "@/server/ai/run";
import { log } from "@/lib/logger";
import { indexResume } from "@/server/rag/indexer";

/** Returns the user's primary resume, or the most recently updated one. */
export async function getResume() {
  const user = await requireUserForAction();
  return client.resume.findFirst({
    where: { userId: user.id },
    orderBy: [{ isPrimary: "desc" }, { updatedAt: "desc" }],
  });
}

/** One resume of the user's, by id. Null when it is not theirs. */
export async function getResumeById(resumeId: string) {
  const user = await requireUserForAction();
  return client.resume.findFirst({ where: { id: resumeId, userId: user.id } });
}

/**
 * Every resume the user has, with what is known about each.
 *
 * The schema has supported several resumes per user from the start — that is
 * what the partial unique index on `isPrimary` is for — while the UI only ever
 * read `findFirst`. Tailoring a resume per role is the single most effective
 * thing a candidate can do, and it was impossible.
 */
export async function listResumes() {
  const user = await requireUserForAction();

  return client.resume.findMany({
    where: { userId: user.id },
    orderBy: [{ isPrimary: "desc" }, { updatedAt: "desc" }],
    select: {
      id: true,
      title: true,
      isPrimary: true,
      updatedAt: true,
      createdAt: true,
      _count: { select: { versions: true, analyses: true } },
      analyses: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { overallScore: true, atsScore: true, createdAt: true },
      },
    },
  });
}

export async function createResume(title?: string) {
  const user = await requireUserForAction();

  const count = await client.resume.count({ where: { userId: user.id } });

  const resume = await client.resume.create({
    data: {
      userId: user.id,
      title: title?.trim() || `Resume ${count + 1}`,
      content: "",
      // The first one is primary by necessity; later ones never steal it.
      isPrimary: count === 0,
    },
  });

  revalidatePath("/resume");
  return resume;
}

/**
 * Makes one resume the primary.
 *
 * In a transaction, clearing the old primary first: the partial unique index
 * `UNIQUE (userId) WHERE isPrimary` means setting a second one before clearing
 * the first is a constraint violation, not a last-write-wins.
 */
export async function setPrimaryResume(resumeId: string) {
  const user = await requireUserForAction();

  const resume = await client.resume.findFirst({
    where: { id: resumeId, userId: user.id },
    select: { id: true },
  });
  if (!resume) throw new Error("That resume is not yours");

  await client.$transaction([
    client.resume.updateMany({
      where: { userId: user.id, isPrimary: true },
      data: { isPrimary: false },
    }),
    client.resume.update({ where: { id: resume.id }, data: { isPrimary: true } }),
  ]);

  revalidatePath("/resume");
}

export async function renameResume(resumeId: string, title: string) {
  const user = await requireUserForAction();
  const trimmed = title.trim();
  if (!trimmed) throw new Error("A resume needs a name");

  const { count } = await client.resume.updateMany({
    where: { id: resumeId, userId: user.id },
    data: { title: trimmed.slice(0, 120) },
  });
  if (count === 0) throw new Error("That resume is not yours");

  revalidatePath("/resume");
}

/**
 * Deletes a resume, and promotes another to primary if it was the one.
 *
 * Leaving a user with resumes but no primary would make `getResume()` fall
 * back to "most recently updated", which quietly changes which resume the
 * cover-letter generator grounds itself in.
 */
export async function deleteResume(resumeId: string) {
  const user = await requireUserForAction();

  const resume = await client.resume.findFirst({
    where: { id: resumeId, userId: user.id },
    select: { id: true, isPrimary: true },
  });
  if (!resume) throw new Error("That resume is not yours");

  await client.resume.delete({ where: { id: resume.id } });

  if (resume.isPrimary) {
    const next = await client.resume.findFirst({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      select: { id: true },
    });
    if (next) await client.resume.update({ where: { id: next.id }, data: { isPrimary: true } });
  }

  revalidatePath("/resume");
}

/** A resume's saved history, newest first. */
export async function getResumeVersions(resumeId: string) {
  const user = await requireUserForAction();

  return client.resumeVersion.findMany({
    where: { resumeId, resume: { userId: user.id } },
    orderBy: { version: "desc" },
    take: 20,
    select: { id: true, version: true, note: true, createdAt: true, content: true },
  });
}

/**
 * Restores a version, after snapshotting what is being replaced.
 *
 * Restoring is itself a change worth keeping, so the current content becomes a
 * version too — undoing a restore is otherwise impossible.
 */
export async function restoreResumeVersion(resumeId: string, versionId: string) {
  const user = await requireUserForAction();

  const version = await client.resumeVersion.findFirst({
    where: { id: versionId, resumeId, resume: { userId: user.id } },
    select: { content: true, version: true },
  });
  if (!version) throw new Error("That version is not yours");

  await saveResume(version.content, resumeId, `Restored version ${version.version}`);
  revalidatePath("/resume");
}

/**
 * Saves a resume, keeping the previous content as a version.
 *
 * `ResumeVersion` was in the schema with nothing writing to it, so every save
 * destroyed the last one — in an editor whose whole job is iterating on
 * wording. The snapshot holds the content being *replaced*, so version N is
 * what the resume looked like before the N-th change.
 */
export async function saveResume(content: string, resumeId?: string, note?: string) {
  const user = await requireUserForAction();

  const existing = resumeId
    ? await client.resume.findFirst({
        where: { id: resumeId, userId: user.id },
        select: { id: true, content: true },
      })
    : await client.resume.findFirst({
        where: { userId: user.id },
        orderBy: [{ isPrimary: "desc" }, { updatedAt: "desc" }],
        select: { id: true, content: true },
      });

  if (resumeId && !existing) throw new Error("That resume is not yours");

  const resume = existing
    ? await client.$transaction(async (tx) => {
        // Only when something actually changed: autosave on an unchanged
        // document would otherwise fill the history with identical rows.
        if (existing.content.trim() && existing.content !== content) {
          const last = await tx.resumeVersion.findFirst({
            where: { resumeId: existing.id },
            orderBy: { version: "desc" },
            select: { version: true },
          });

          await tx.resumeVersion.create({
            data: {
              resumeId: existing.id,
              version: (last?.version ?? 0) + 1,
              content: existing.content,
              note: note ?? null,
            },
          });
        }

        return tx.resume.update({ where: { id: existing.id }, data: { content } });
      })
    : await client.resume.create({
        data: { userId: user.id, title: "My resume", content, isPrimary: true },
      });

  /**
   * Re-index for retrieval (task 4.3). Best-effort on purpose: with no
   * embedding provider configured the indexer throws, and a resume save must
   * never fail because search is unavailable. The scheduled backfill picks up
   * anything missed here.
   */
  try {
    await indexResume(resume.id);
  } catch (error) {
    log("resume").warn(
      { resumeId: resume.id, err: error instanceof Error ? error.message : "unknown" },
      "failed to index resume for retrieval",
    );
  }

  revalidatePath("/resume");
  return resume;
}

/**
 * Strengthens one resume entry.
 *
 * `current` used to be interpolated into the prompt inside double quotes:
 * `Current content: "${current}"`. Any quote character in the user's own text
 * closed that string early, which made the rest of the prompt steerable by
 * whatever followed. It is now a length-capped `<untrusted_data>` block.
 *
 * Returns the rationale and missing metrics alongside the text, so the UI can
 * show what changed instead of silently overwriting the user's words — and so
 * the model has somewhere to put "a number would help here" rather than
 * inventing one.
 */
export async function improveWithAI({
  current,
  type,
}: {
  current: string;
  type: string;
}): Promise<AiActionResult<ResumeImproveOutput>> {
  const user = await requireUserForAction();

  const { system, prompt, schemaName, schemaDescription } = buildResumeImprovePrompt({
    current,
    type,
    industry: user.profile?.industry ?? null,
    skills: user.profile?.skills ?? [],
  });

  return aiResult(async () => {
    const { object } = await runStructured({
      userId: user.id,
      feature: "RESUME_IMPROVE",
      schema: resumeImproveSchema,
      system,
      prompt,
      schemaName,
      schemaDescription,
    });

    return object;
  });
}
