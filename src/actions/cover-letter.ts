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
import type { CoverLetter } from "@/generated/prisma/client";

type CoverLetterData = {
  jobTitle: string;
  companyName: string;
  jobDescription: string;
  tone?: CoverLetterPromptInput["tone"];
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
};

export async function generateCoverLetter(
  data: CoverLetterData,
): Promise<AiActionResult<GeneratedCoverLetter>> {
  const user = await requireUserForAction();
  const profile = user.profile;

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
        content: object.content,
        jobDescription: data.jobDescription,
        companyName: data.companyName,
        jobTitle: data.jobTitle,
        status: "COMPLETED",
      },
    });

    revalidatePath("/ai-cover-letter");

    // The structured extras are returned but not persisted: CoverLetter has
    // no column for them yet. Task 5.x adds those.
    return {
      ...coverLetter,
      subject: object.subject,
      highlightedSkills: object.highlightedSkills,
      gaps: object.gaps,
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
