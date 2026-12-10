"use server";

import { revalidatePath } from "next/cache";

import type { ResumeAnalysis } from "@/generated/prisma/client";
import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import { aiResult, type AiActionResult } from "@/server/ai/result";
import { runStructured } from "@/server/ai/run";
import {
  blendScores,
  buildResumeRoastPrompt,
  resumeRoastSchema,
  PROMPT_VERSION,
  type RoastTone,
} from "@/server/ai/prompts/resume-roast";
import { requireUserForAction } from "@/server/auth/require-user";
import { ground } from "@/server/rag/ground";
import { auditResume, type AtsAudit } from "@/server/resume/ats";
import { keywordGaps, type KeywordGapReport } from "@/server/resume/keywords";

const logger = log("resume:roast");

/**
 * Scoring a resume.
 *
 * The order of operations is the point: everything that can be computed is
 * computed first — the ATS audit, the keyword gaps counted across real
 * postings, the target posting's own requirement passages — and only then is
 * the model asked for the part that needs judgement. So a quota-exhausted user
 * still gets the audit and the gaps, and the numbers on screen do not move
 * when nothing about the document changed.
 */

export type RoastResult = {
  analysisId: string;
  overallScore: number;
  atsScore: number;
  writingScore: number;
  audit: AtsAudit;
  keywords: KeywordGapReport;
  verdict: string;
  roast: string | null;
  strengths: string[];
  sections: { section: string; grade: number; comment: string }[];
  issues: {
    severity: "HIGH" | "MEDIUM" | "LOW";
    section: string;
    problem: string;
    fix: string;
    before: string | null;
    after: string | null;
  }[];
  job: { id: string; title: string; company: string } | null;
};

export async function roastResume(
  resumeId: string,
  options: { tone?: RoastTone; jobId?: string | null } = {},
): Promise<AiActionResult<RoastResult>> {
  return aiResult(async () => {
    const user = await requireUserForAction();
    const tone = options.tone ?? "constructive";

    const resume = await client.resume.findFirst({
      // Scoped: a resume id from a URL is not proof of ownership.
      where: { id: resumeId, userId: user.id },
      select: { id: true, content: true, title: true },
    });
    if (!resume) throw new Error("That resume is not yours, or no longer exists");

    const job = options.jobId
      ? await client.job.findUnique({
          where: { id: options.jobId },
          select: { id: true, title: true, company: true, descriptionText: true },
        })
      : null;

    // Free, deterministic, and useful on their own.
    const audit = auditResume(resume.content);
    const keywords = await keywordGaps(user.id, resume.content, { jobId: job?.id ?? null });

    /**
     * The posting's own words, from the index (task 4.2), so a fix can say
     * "they ask for X" rather than paraphrasing a description we never read.
     * Best-effort: retrieval being unavailable must not stop the teardown.
     */
    const grounding = job
      ? await ground(`${job.title} ${job.company}\n${job.descriptionText ?? ""}`, {
          filters: { kinds: ["JOB"], refIds: [job.id] },
          tokenBudget: 600,
        })
      : null;

    const { system, prompt, schemaName, schemaDescription } = buildResumeRoastPrompt({
      resume: resume.content,
      tone,
      audit,
      keywordGaps: keywords.gaps,
      keywordSource: keywords.source,
      industry: user.profile?.industry ?? null,
      seniority: user.profile?.seniority ?? null,
      targetRoles: user.profile?.targetRoles ?? [],
      jobExcerpts: grounding?.excerpts ?? [],
      jobTitle: job?.title ?? null,
      jobCompany: job?.company ?? null,
    });

    const { object, model, tokensUsed } = await runStructured({
      userId: user.id,
      feature: "RESUME_ROAST",
      schema: resumeRoastSchema,
      system,
      prompt,
      schemaName,
      schemaDescription,
    });

    const overallScore = blendScores(object.writingScore, audit.score);

    const analysis = await client.resumeAnalysis.create({
      data: {
        resumeId: resume.id,
        jobId: job?.id ?? null,
        overallScore,
        // The deterministic one, never the model's guess at it.
        atsScore: audit.score,
        sections: object.sections,
        verdict: object.verdict,
        roast: tone === "brutal" ? (object.roast ?? null) : null,
        strengths: object.strengths,
        issues: object.issues,
        keywordGaps: keywords.gaps.map((gap) => gap.keyword),
        model,
        promptVersion: PROMPT_VERSION,
        tokensUsed,
      },
      select: { id: true },
    });

    logger.info(
      { resumeId: resume.id, tone, overallScore, atsScore: audit.score, tokensUsed },
      "resume analysed",
    );

    revalidatePath(`/resume/${resume.id}/roast`);
    revalidatePath("/resume");

    return {
      analysisId: analysis.id,
      overallScore,
      atsScore: audit.score,
      writingScore: object.writingScore,
      audit,
      keywords,
      verdict: object.verdict,
      roast: tone === "brutal" ? (object.roast ?? null) : null,
      strengths: object.strengths,
      sections: object.sections,
      issues: object.issues.map((issue) => ({
        ...issue,
        before: issue.before ?? null,
        after: issue.after ?? null,
      })),
      job: job ? { id: job.id, title: job.title, company: job.company } : null,
    };
  });
}

/**
 * The audit and the keyword gaps, with no model call.
 *
 * This is what the roast page renders before anybody presses the button, and
 * what it still renders when the quota is gone. Two thirds of the feedback in
 * this product does not need a model, and putting it behind one was the old
 * design's mistake.
 */
export async function auditResumeNow(
  resumeId: string,
): Promise<{ audit: AtsAudit; keywords: KeywordGapReport } | null> {
  const user = await requireUserForAction();

  const resume = await client.resume.findFirst({
    where: { id: resumeId, userId: user.id },
    select: { id: true, content: true },
  });
  if (!resume) return null;

  return {
    audit: auditResume(resume.content),
    keywords: await keywordGaps(user.id, resume.content),
  };
}

/** The analyses already run for a resume, newest first. */
export async function getResumeAnalyses(resumeId: string): Promise<ResumeAnalysis[]> {
  const user = await requireUserForAction();

  return client.resumeAnalysis.findMany({
    where: { resumeId, resume: { userId: user.id } },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
}
