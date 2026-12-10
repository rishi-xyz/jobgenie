import "server-only";

import { client } from "@/lib/prisma";
import { jobSkills, mentionsSkill, normaliseSkill } from "@/server/jobs/match";

/**
 * Keyword gaps, grounded in postings that actually exist.
 *
 * The old "missing keywords" advice in products like this is a model guessing
 * what a role wants. This counts: it takes the postings this user is matched
 * against, aggregates the skills they ask for, and subtracts what the resume
 * already says. Every keyword returned therefore comes with the number of real
 * postings behind it, which is what makes "add Kubernetes" an argument rather
 * than an opinion.
 *
 * It costs no model call, so it still works when the day's quota is gone.
 */

export type KeywordGap = {
  keyword: string;
  /** How many of the sampled postings ask for it. */
  postings: number;
  /** Share of the sample, 0-1. */
  share: number;
};

export type KeywordGapReport = {
  gaps: KeywordGap[];
  /** Keywords the resume already covers, for the "you have these" half. */
  covered: string[];
  /** How many postings the demand signal was computed from. */
  sampleSize: number;
  /**
   * Where the sample came from, so the UI can say so. A gap drawn from one
   * target posting means something different from one drawn from the corpus.
   */
  source: "job" | "matches" | "corpus";
};

const DEFAULT_SAMPLE = 40;
const DEFAULT_LIMIT = 15;

export async function keywordGaps(
  userId: string,
  resumeText: string,
  options: { jobId?: string | null; sampleSize?: number; limit?: number } = {},
): Promise<KeywordGapReport> {
  const sampleSize = options.sampleSize ?? DEFAULT_SAMPLE;
  const limit = options.limit ?? DEFAULT_LIMIT;

  const { postings, source } = await samplePostings(userId, options.jobId ?? null, sampleSize);

  // Count demand across the sample, keeping the first spelling seen so the UI
  // shows "TypeScript" rather than "typescript".
  const demand = new Map<string, { label: string; count: number }>();

  for (const posting of postings) {
    // De-duplicated per posting: a tag list with "react" twice is one posting
    // asking for React, not two.
    const seen = new Set<string>();

    for (const skill of jobSkills(posting)) {
      const key = normaliseSkill(skill);
      if (!key || seen.has(key)) continue;
      if (!looksLikeSkill(skill, posting.descriptionText)) continue;
      seen.add(key);

      const entry = demand.get(key);
      if (entry) entry.count++;
      else demand.set(key, { label: skill, count: 1 });
    }
  }

  const gaps: KeywordGap[] = [];
  const covered: string[] = [];

  for (const [, { label, count }] of [...demand.entries()].sort(
    (a, b) => b[1].count - a[1].count,
  )) {
    if (mentionsSkill(resumeText, label)) {
      covered.push(label);
      continue;
    }
    gaps.push({
      keyword: label,
      postings: count,
      share: postings.length === 0 ? 0 : count / postings.length,
    });
  }

  return {
    gaps: gaps.slice(0, limit),
    covered: covered.slice(0, limit),
    sampleSize: postings.length,
    source,
  };
}

type SampledPosting = { tags: string[]; descriptionText: string | null };

/**
 * Whether a tag is a skill at all.
 *
 * The first run against real data returned "All Cost Center", "Customer
 * Cluster Finance", "Platform - SRE" and "HR & Recruiting" as keywords to add
 * to a resume. Those are Arbeitnow's internal department and cost-centre
 * labels, which arrive in the same `tags` array as "React" and "Terraform" and
 * are indistinguishable by shape.
 *
 * They are distinguishable by corroboration: a real requirement is also
 * written in the posting's prose, and a taxonomy label never is. That is the
 * test applied below. The cheap structural rejections come first — a
 * three-word phrase joined by "&" or " - " is a department, not a tool.
 */
function looksLikeSkill(tag: string, prose: string | null): boolean {
  const trimmed = tag.trim();
  if (trimmed.length < 2 || trimmed.length > 40) return false;

  // Department labels: "DevOps & Infrastructure", "Platform - SRE".
  if (/\s[&/]\s|\s-\s/.test(trimmed)) return false;

  // "Machine learning" and "Google Cloud" are skills; "All Cost Center" and
  // "Customer Cluster Finance" are filing systems.
  if (trimmed.split(/\s+/).length > 2) return false;

  // A posting with no prose cannot corroborate anything, so the structural
  // rules are all there is. Better than discarding the posting entirely.
  if (!prose) return true;

  return mentionsSkill(prose, trimmed);
}

/**
 * Where the demand signal comes from, in order of how much it means.
 *
 * A single target posting is the strongest signal and the narrowest. The user's
 * own matches are next: they are the roles they are actually being ranked
 * against. The whole corpus is the last resort — true, but about the market
 * rather than about them — and the report says which one it used.
 */
async function samplePostings(
  userId: string,
  jobId: string | null,
  sampleSize: number,
): Promise<{ postings: SampledPosting[]; source: KeywordGapReport["source"] }> {
  if (jobId) {
    const job = await client.job.findUnique({
      where: { id: jobId },
      select: { tags: true, descriptionText: true },
    });
    if (job) return { postings: [job], source: "job" };
  }

  const matched = await client.jobMatch.findMany({
    where: { userId },
    orderBy: { score: "desc" },
    take: sampleSize,
    select: { job: { select: { tags: true, descriptionText: true } } },
  });

  if (matched.length > 0) {
    return { postings: matched.map((match) => match.job), source: "matches" };
  }

  // Nothing scored yet — a new user before the first matches:compute run.
  const recent = await client.job.findMany({
    orderBy: [{ publishedAt: "desc" }, { ingestedAt: "desc" }],
    take: sampleSize,
    select: { tags: true, descriptionText: true },
  });

  return { postings: recent, source: "corpus" };
}
