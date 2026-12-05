import "server-only";

import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import {
  scoreJob,
  type MatchCandidate,
  type MatchJob,
  type MatchResult,
} from "@/server/jobs/match";
import { parseVectorLiteral, toVectorLiteral } from "@/server/rag/embed";

const logger = log("jobs:match");

/**
 * Match computation: the I/O half of scoring.
 *
 * `match.ts` holds the weights and is pure; this loads the candidate, the
 * postings and the one learned signal, then writes `JobMatch` rows.
 *
 * It is a scheduled job rather than a request-time computation because the
 * useful ordering is "best matches first" across every recent posting, and
 * that cannot be paginated out of a function that scores only the page it is
 * showing. Precomputing also means the `/jobs` list is a plain indexed query
 * on `job_match.score`.
 */

/** Postings older than this are not worth scoring; most are already filled. */
const DEFAULT_MAX_AGE_DAYS = 30;
/** Per user, per run. Bounded so one user cannot own the whole budget. */
const DEFAULT_JOB_LIMIT = 400;
const UPSERT_BATCH = 100;

export type ComputeOptions = {
  maxAgeDays?: number;
  jobLimit?: number;
  signal?: AbortSignal;
};

export type UserMatchSummary = {
  userId: string;
  scored: number;
  written: number;
  /** Null when the user has no indexed resume: scoring fell back to profile. */
  usedResumeVector: boolean;
  topScore: number | null;
};

/**
 * The candidate's resume as one vector: the mean of its chunk embeddings.
 *
 * A single averaged vector rather than per-chunk comparison because a resume's
 * chunks are all about the same person, so the maximum over chunks is reached
 * by whichever chunk happens to be longest, not by the one that matters. The
 * mean is also one query and one comparison per posting instead of n×m.
 *
 * `AVG(vector)` is a pgvector aggregate, not something Prisma can express, and
 * `chunk.embedding` is `Unsupported("vector(1024)")` — Prisma can neither read
 * nor write it — so this is raw SQL of necessity.
 */
export async function resumeVector(userId: string): Promise<number[] | null> {
  const rows = await client.$queryRaw<{ vector: string | null }[]>`
    SELECT AVG(c.embedding)::text AS vector
      FROM chunk c
      JOIN document d ON d.id = c."documentId"
     WHERE d.kind = 'RESUME'
       AND d."userId" = ${userId}
       AND c.embedding IS NOT NULL
  `;

  const literal = rows[0]?.vector;
  if (!literal) return null;

  const vector = parseVectorLiteral(literal);
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  // An all-zero mean would make every cosine distance undefined.
  if (!Number.isFinite(norm) || norm === 0) return null;

  return vector.map((value) => value / norm);
}

/**
 * Cosine similarity between the candidate vector and each posting's nearest
 * chunk, for the postings that are indexed.
 *
 * Nearest rather than average: a posting's chunks cover requirements, benefits
 * and the company boilerplate, and averaging them dilutes the requirements —
 * the only part a resume should be compared against.
 */
export async function jobSimilarities(
  vector: number[],
  jobIds: string[],
): Promise<Map<string, number>> {
  if (jobIds.length === 0) return new Map();

  const rows = await client.$queryRaw<{ jobId: string; similarity: number }[]>`
    SELECT d."refId" AS "jobId",
           1 - MIN(c.embedding <=> ${toVectorLiteral(vector)}::vector) AS similarity
      FROM chunk c
      JOIN document d ON d.id = c."documentId"
     WHERE d.kind = 'JOB'
       AND d."refId" = ANY(${jobIds})
       AND c.embedding IS NOT NULL
     GROUP BY d."refId"
  `;

  return new Map(rows.map((row) => [row.jobId, Number(row.similarity)]));
}

/** Scores and stores matches for one user. */
export async function computeMatchesForUser(
  userId: string,
  options: ComputeOptions = {},
): Promise<UserMatchSummary> {
  const maxAgeDays = options.maxAgeDays ?? DEFAULT_MAX_AGE_DAYS;
  const jobLimit = options.jobLimit ?? DEFAULT_JOB_LIMIT;

  const profile = await client.profile.findUnique({
    where: { userId },
    select: {
      skills: true,
      targetRoles: true,
      seniority: true,
      yearsExperience: true,
      location: true,
      workMode: true,
      salaryExpectation: true,
      salaryCurrency: true,
    },
  });

  // Nothing to match against. Onboarding is what fills this in.
  if (!profile) {
    return { userId, scored: 0, written: 0, usedResumeVector: false, topScore: null };
  }

  const candidate: MatchCandidate = profile;
  const cutoff = new Date(Date.now() - maxAgeDays * 86_400_000);

  const jobs = await client.job.findMany({
    where: {
      OR: [{ publishedAt: { gte: cutoff } }, { publishedAt: null, ingestedAt: { gte: cutoff } }],
    },
    orderBy: [{ publishedAt: "desc" }, { ingestedAt: "desc" }],
    take: jobLimit,
    select: {
      id: true,
      title: true,
      company: true,
      tags: true,
      descriptionText: true,
      location: true,
      isRemote: true,
      workMode: true,
      salaryMin: true,
      salaryMax: true,
      salaryCurrency: true,
    },
  });

  if (jobs.length === 0) {
    return { userId, scored: 0, written: 0, usedResumeVector: false, topScore: null };
  }

  const vector = await resumeVector(userId);
  const similarities = vector
    ? await jobSimilarities(
        vector,
        jobs.map((job) => job.id),
      )
    : new Map<string, number>();

  const results = jobs.map((job) =>
    scoreJob(candidate, job as MatchJob, similarities.get(job.id) ?? null),
  );

  options.signal?.throwIfAborted();
  const written = await writeMatches(userId, results);

  return {
    userId,
    scored: results.length,
    written,
    usedResumeVector: vector !== null,
    topScore: results.reduce((best, result) => Math.max(best, result.score), 0),
  };
}

/**
 * Writes the scores.
 *
 * Delete-then-insert inside a transaction, in batches, rather than an upsert
 * per row: a run scores up to 400 postings for every onboarded user, and 400
 * round trips per user turns a two-second job into a two-minute one.
 *
 * The alternative was a raw `INSERT ... ON CONFLICT`, which would also have to
 * invent its own ids — `@default(cuid())` is generated by Prisma's client, not
 * by Postgres, so a raw insert supplies the primary key itself or violates NOT
 * NULL. Going through `createMany` keeps id generation where the rest of the
 * schema has it, and the enclosing transaction means the window where a user's
 * matches are missing is never observed.
 */
async function writeMatches(userId: string, results: MatchResult[]): Promise<number> {
  let written = 0;

  for (let offset = 0; offset < results.length; offset += UPSERT_BATCH) {
    const slice = results.slice(offset, offset + UPSERT_BATCH);

    written += await client.$transaction(async (tx) => {
      await tx.jobMatch.deleteMany({
        where: { userId, jobId: { in: slice.map((result) => result.jobId) } },
      });

      const { count } = await tx.jobMatch.createMany({
        data: slice.map((result) => ({
          userId,
          jobId: result.jobId,
          score: result.score,
          reasons: result.reasons,
          missingSkills: result.missingSkills,
          computedAt: new Date(),
        })),
      });

      return count;
    });
  }

  return written;
}

/** Scores every onboarded user. The body of `matches:compute`. */
export async function computeAllMatches(options: ComputeOptions = {}): Promise<{
  users: number;
  scored: number;
  written: number;
  failed: number;
}> {
  const profiles = await client.profile.findMany({
    where: { onboardedAt: { not: null } },
    select: { userId: true },
  });

  let scored = 0;
  let written = 0;
  let failed = 0;

  for (const { userId } of profiles) {
    options.signal?.throwIfAborted();

    try {
      const summary = await computeMatchesForUser(userId, options);
      scored += summary.scored;
      written += summary.written;
    } catch (error) {
      // One user's bad data must not stop the rest of the run.
      failed++;
      logger.warn(
        { userId, err: error instanceof Error ? error.message : "unknown" },
        "match computation failed for user",
      );
    }
  }

  logger.info({ users: profiles.length, scored, written, failed }, "matches computed");
  return { users: profiles.length, scored, written, failed };
}
