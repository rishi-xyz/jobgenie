"use server";

import { revalidatePath } from "next/cache";

import { client } from "@/lib/prisma";
import { requireUserForAction } from "@/server/auth/require-user";
import {
  buildCoverLetterPrompt,
  coverLetterSchema,
  type CoverLetterPromptInput,
} from "@/server/ai/prompts/cover-letter";
import { aiResult, type AiActionResult } from "@/server/ai/result";
import { runStructured } from "@/server/ai/run";
import { groundCoverLetter, linkCitations, type Citation } from "@/server/rag/ground";
import type { CoverLetter } from "@/generated/prisma/client";

type CoverLetterData = {
  jobTitle: string;
  companyName: string;
  jobDescription: string;
  tone?: CoverLetterPromptInput["tone"];
  /** Set when generating from a saved posting rather than pasted text. */
  jobId?: string | null;
};

/**
 * Generates and stores a cover letter.
 *
 * Now goes through the gateway, which means: the job description is capped and
 * wrapped in an `<untrusted_data>` block instead of being interpolated raw
 * into the prompt (it is the most attacker-controlled field in the product),
 * the output is Zod-validated, the call is quota'd and logged, and a user's
 * own API key is used when they have one.
 *
 * The model now returns a subject line, the skills it leaned on and the gaps
 * it could not evidence, rather than one opaque markdown blob.
 */
export type GeneratedCoverLetter = CoverLetter & {
  subject: string;
  highlightedSkills: string[];
  gaps: string[];
  /** What the letter was grounded in, for the UI's source chips (task 4.4). */
  citations: Citation[];
};

export async function generateCoverLetter(
  data: CoverLetterData,
): Promise<AiActionResult<GeneratedCoverLetter>> {
  const user = await requireUserForAction();
  const profile = user.profile;

  /**
   * Retrieval (task 4.3). The prompt used to get four profile fields and a job
   * description, so every concrete achievement in the letter was invented.
   * It now gets the passages from the user's own resume that this posting is
   * closest to — and, when the posting is one we have indexed, its own
   * requirement passages.
   */
  const grounding = await groundCoverLetter({
    userId: user.id,
    jobTitle: data.jobTitle,
    companyName: data.companyName,
    jobDescription: data.jobDescription,
    jobId: data.jobId ?? null,
  });

  const { system, prompt, schemaName, schemaDescription } = buildCoverLetterPrompt({
    jobTitle: data.jobTitle,
    companyName: data.companyName,
    jobDescription: data.jobDescription,
    tone: data.tone,
    profile: {
      industry: profile?.industry ?? null,
      yearsExperience: profile?.yearsExperience ?? null,
      skills: profile?.skills ?? [],
      bio: profile?.bio ?? null,
      headline: profile?.headline ?? null,
    },
    resumeExcerpts: grounding.excerpts,
  });

  return aiResult(async () => {
    const { object } = await runStructured({
      userId: user.id,
      feature: "COVER_LETTER",
      schema: coverLetterSchema,
      system,
      prompt,
      schemaName,
      schemaDescription,
      // A job description is third-party text, so this is the one feature
      // where moderating the input is worth the extra call when enabled.
      moderate: true,
    });

    const coverLetter = await client.coverLetter.create({
      data: {
        userId: user.id,
        jobId: data.jobId ?? null,
        // Markers the model used become links; ones it invented are removed
        // rather than rendered as a citation to a source that never existed.
        content: linkCitations(object.content, grounding.citations),
        jobDescription: data.jobDescription,
        companyName: data.companyName,
        jobTitle: data.jobTitle,
        tone: data.tone ?? "PROFESSIONAL",
        status: "COMPLETED",
      },
    });

    revalidatePath("/ai-cover-letter");

    // The structured extras are returned but not persisted: CoverLetter has
    // no column for them yet. Task 5.x adds those, which is also when a
    // reopened letter will show its sources again rather than only the
    // freshly generated one.
    return {
      ...coverLetter,
      subject: object.subject,
      highlightedSkills: object.highlightedSkills,
      gaps: object.gaps,
      citations: grounding.citations,
    };
  });
}

export async function getCoverLetters() {
  const user = await requireUserForAction();
  return client.coverLetter.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });
}

export async function getCoverLetter(id: string) {
  const user = await requireUserForAction();
  return client.coverLetter.findFirst({ where: { id, userId: user.id } });
}

export async function deleteCoverLetter(id: string) {
  const user = await requireUserForAction();
  // deleteMany scoped by userId: a delete keyed on id alone would let one user
  // delete another's letter if the id ever leaked.
  const { count } = await client.coverLetter.deleteMany({ where: { id, userId: user.id } });
  revalidatePath("/ai-cover-letter");
  return { deleted: count };
}
