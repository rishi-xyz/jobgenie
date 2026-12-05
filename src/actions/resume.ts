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

export async function saveResume(content: string) {
  const user = await requireUserForAction();

  const existing = await client.resume.findFirst({
    where: { userId: user.id },
    orderBy: [{ isPrimary: "desc" }, { updatedAt: "desc" }],
    select: { id: true },
  });

  const resume = existing
    ? await client.resume.update({ where: { id: existing.id }, data: { content } })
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
