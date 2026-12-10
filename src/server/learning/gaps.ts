import "server-only";

import { client } from "@/lib/prisma";
import { jobSkills, mentionsSkill, normaliseSkill } from "@/server/jobs/match";

/**
 * The skill-gap radar.
 *
 * The same idea as the resume keyword report, aimed at a different question.
 * That one asks "what is missing from this document"; this asks "what is
 * missing from me", and so it reads the profile's own skill list as well as
 * the resume, and reports demand for everything — covered or not — because a
 * radar with only the holes on it tells a user nothing about where they
 * already stand.
 *
 * Demand is counted across the postings this user is actually matched against,
 * which is the only sample that answers "in your field" honestly. A plan built
 * on it can say "six of the twelve roles you match ask for this", and that
 * sentence is checkable.
 */

export type SkillDemand = {
  skill: string;
  /** Postings in the sample that ask for it. */
  postings: number;
  /** Share of the sample, 0-1. */
  share: number;
  covered: boolean;
  /** Where the coverage was found, for the UI to explain itself. */
  evidence: "resume" | "profile" | null;
};

export type GapRadar = {
  demand: SkillDemand[];
  gaps: SkillDemand[];
  sampleSize: number;
  /** Average match score of the sample, as a reminder of what it is. */
  averageScore: number | null;
  /** True when there are no matches yet and nothing can be said. */
  empty: boolean;
};

const SAMPLE_SIZE = 40;

export async function skillRadar(
  userId: string,
  options: { sampleSize?: number } = {},
): Promise<GapRadar> {
  const [matches, profile, resume] = await Promise.all([
    client.jobMatch.findMany({
      where: { userId },
      orderBy: { score: "desc" },
      take: options.sampleSize ?? SAMPLE_SIZE,
      select: {
        score: true,
        job: { select: { tags: true, descriptionText: true } },
      },
    }),
    client.profile.findUnique({ where: { userId }, select: { skills: true } }),
    client.resume.findFirst({
      where: { userId },
      orderBy: [{ isPrimary: "desc" }, { updatedAt: "desc" }],
      select: { content: true },
    }),
  ]);

  if (matches.length === 0) {
    return { demand: [], gaps: [], sampleSize: 0, averageScore: null, empty: true };
  }

  const resumeText = resume?.content ?? "";
  const profileSkills = profile?.skills ?? [];

  // Demand, de-duplicated per posting so one tag list cannot inflate a count.
  const demand = new Map<string, { label: string; count: number }>();

  for (const match of matches) {
    const seen = new Set<string>();

    for (const skill of jobSkills(match.job)) {
      const key = normaliseSkill(skill);
      if (!key || seen.has(key)) continue;
      // The same corroboration rule as the resume report: a tag that the
      // posting's own prose never mentions is a board's filing label, not a
      // requirement. See src/server/resume/keywords.ts.
      if (!isSkillLike(skill, match.job.descriptionText)) continue;
      seen.add(key);

      const entry = demand.get(key);
      if (entry) entry.count++;
      else demand.set(key, { label: skill, count: 1 });
    }
  }

  const rows: SkillDemand[] = [...demand.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map(({ label, count }) => {
      const inResume = resumeText ? mentionsSkill(resumeText, label) : false;
      const inProfile = profileSkills.some(
        (skill) => normaliseSkill(skill) === normaliseSkill(label),
      );

      return {
        skill: label,
        postings: count,
        share: count / matches.length,
        covered: inResume || inProfile,
        /**
         * The resume wins when both have it: that is the document an employer
         * reads, so "it is on your resume" is the stronger statement.
         */
        evidence: inResume ? ("resume" as const) : inProfile ? ("profile" as const) : null,
      };
    });

  const scored = matches.filter((match) => match.score !== null);

  return {
    demand: rows,
    gaps: rows.filter((row) => !row.covered),
    sampleSize: matches.length,
    averageScore: scored.length
      ? Math.round(scored.reduce((sum, match) => sum + Number(match.score), 0) / scored.length)
      : null,
    empty: false,
  };
}

/** Shared with the resume keyword report; see its `looksLikeSkill`. */
function isSkillLike(tag: string, prose: string | null): boolean {
  const trimmed = tag.trim();
  if (trimmed.length < 2 || trimmed.length > 40) return false;
  if (/\s[&/]\s|\s-\s/.test(trimmed)) return false;
  if (trimmed.split(/\s+/).length > 2) return false;
  if (!prose) return true;
  return mentionsSkill(prose, trimmed);
}
