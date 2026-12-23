import "server-only";

import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import {
  blendScores,
  buildResumeRoastPrompt,
  PROMPT_VERSION,
  resumeRoastSchema,
  type RoastTone,
} from "@/server/ai/prompts/resume-roast";
import { aiResult, type AiActionResult } from "@/server/ai/result";
import { runStructured } from "@/server/ai/run";
import { ground } from "@/server/rag/ground";
import { auditResume, type AtsAudit } from "@/server/resume/ats";
import { isQuoteFrom } from "@/server/resume/guard";
import { keywordGaps, type KeywordGapReport } from "@/server/resume/keywords";
import type { ReadResume, ResumeNotes } from "@/server/resume/upload";

const logger = log("resume:roast");

/**
 * An opinion on one uploaded resume. Nothing about it is stored.
 *
 * Everything that can be computed is computed first: the structural checks,
 * and the keywords counted across real postings. Only then is a model asked
 * for the part that needs judgement. So the checks come back even when the
 * model does not, and they come out the same for the same file.
 */

export type Roast = {
  overallScore: number;
  writingScore: number;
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
};

export type ResumeReport = {
  audit: AtsAudit;
  keywords: KeywordGapReport;
  notes: ResumeNotes;
  job: { id: string; title: string; company: string } | null;
  /** The model's half, or why there is none. */
  roast: AiActionResult<Roast>;
};

export async function roastResume(input: {
  user: {
    id: string;
    profile: { industry: string | null; seniority: string | null; targetRoles: string[] } | null;
  };
  resume: ReadResume;
  tone: RoastTone;
  jobId: string | null;
}): Promise<ResumeReport> {
  const { user, resume, tone } = input;

  const job = input.jobId
    ? await client.job.findUnique({
        where: { id: input.jobId },
        select: { id: true, title: true, company: true, descriptionText: true },
      })
    : null;

  const audit = auditResume(resume.text);
  const keywords = await keywordGaps(user.id, resume.text, { jobId: job?.id ?? null });

  const roast = await aiResult(async (): Promise<Roast> => {
    // The posting's own words, so a fix can say "they ask for X". Best effort.
    const grounding = job
      ? await ground(`${job.title} ${job.company}\n${job.descriptionText ?? ""}`, {
          filters: { kinds: ["JOB"], refIds: [job.id] },
          tokenBudget: 600,
        })
      : null;

    const { system, prompt, schemaName, schemaDescription } = buildResumeRoastPrompt({
      resume: resume.forModel,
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
      moderate: true,
    });

    const overallScore = blendScores(object.writingScore, audit.score);
    logger.info(
      { tone, overallScore, atsScore: audit.score, model, tokensUsed, version: PROMPT_VERSION },
      "resume roasted",
    );

    return {
      overallScore,
      writingScore: object.writingScore,
      verdict: object.verdict,
      roast: tone === "brutal" ? (object.roast ?? null) : null,
      strengths: object.strengths,
      sections: object.sections,
      issues: object.issues.map((issue) => {
        // A made-up quote is worse than none, and so is the rewrite of it.
        const quoted = issue.before ? isQuoteFrom(resume.forModel, issue.before) : false;
        return {
          ...issue,
          before: quoted ? issue.before! : null,
          after: quoted || !issue.before ? (issue.after ?? null) : null,
        };
      }),
    };
  });

  return {
    audit,
    keywords,
    notes: resume.notes,
    job: job ? { id: job.id, title: job.title, company: job.company } : null,
    roast,
  };
}
