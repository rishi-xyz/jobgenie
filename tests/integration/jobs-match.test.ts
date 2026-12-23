import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { client } from "@/lib/prisma";
import type { MatchReason } from "@/server/jobs/match";
import {
  computeAllMatches,
  computeMatchesForUser,
  jobSimilarities,
  profileVector,
} from "@/server/jobs/compute";
import { clearEmbeddingCache } from "@/server/rag/embed";
import { indexJob } from "@/server/rag/indexer";
import { fakeEmbeddingModel } from "../helpers/embeddings";

/**
 * Match computation, against real Postgres with pgvector.
 *
 * The scoring itself is unit-tested; what needs a database is the part that
 * cannot be faked: the per-posting nearest-chunk distance and the batched write that has to be idempotent
 * because the scheduler is at-least-once.
 *
 * The embedding model is faked (deterministic hashed bag-of-words), so a
 * frontend profile genuinely lands nearer a frontend posting than a nursing one
 * without a network call.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

/** Whether there is an embedding model, which a deployment may not have. */
const embeddings = vi.hoisted(() => ({ available: true }));
vi.mock("@/server/ai/providers", async (original) => {
  const { fakeEmbeddingModel } = await import("../helpers/embeddings");
  const fake = fakeEmbeddingModel();
  return {
    ...(await original<typeof import("@/server/ai/providers")>()),
    resolveEmbeddingModel: () => (embeddings.available ? fake : null),
  };
});

const USER = "match-user";
const OTHER = "match-user-other";
const JOB_FRONTEND = "match-job-frontend";
const JOB_NURSE = "match-job-nurse";
const JOB_UNINDEXED = "match-job-unindexed";

const JOB_IDS = [JOB_FRONTEND, JOB_NURSE, JOB_UNINDEXED];
const model = fakeEmbeddingModel();

const PROFILE = {
  headline: "Senior frontend engineer",
  bio: "I build React and TypeScript interfaces, design systems and Postgres-backed APIs.",
  skills: ["TypeScript", "React", "Postgres"],
  targetRoles: ["Frontend Engineer"],
};

async function wipe() {
  await client.jobMatch.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.document.deleteMany({ where: { refId: { in: JOB_IDS } } });
  await client.job.deleteMany({ where: { id: { in: JOB_IDS } } });
  await client.profile.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.usageLedger.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.dailyUsage.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.user.deleteMany({ where: { id: { in: [USER, OTHER] } } });
}

beforeAll(async () => {
  await wipe();
  clearEmbeddingCache();

  await client.user.createMany({
    data: [
      { id: USER, name: "Match", email: "match@jobgenie.local", updatedAt: new Date() },
      { id: OTHER, name: "Other", email: "match-other@jobgenie.local", updatedAt: new Date() },
    ],
  });

  await client.profile.create({
    data: {
      userId: USER,
      headline: PROFILE.headline,
      bio: PROFILE.bio,
      skills: PROFILE.skills,
      targetRoles: PROFILE.targetRoles,
      seniority: "SENIOR",
      yearsExperience: 7,
      location: "Berlin, Germany",
      workMode: "REMOTE",
      salaryExpectation: 9_000_000,
      salaryCurrency: "EUR",
      industry: "tech",
      subIndustry: "software-development",
      onboardedAt: new Date(),
    },
  });

  await client.job.createMany({
    data: [
      {
        id: JOB_FRONTEND,
        source: "ARBEITNOW",
        sourceId: "match-fe",
        url: "https://example.test/match-fe",
        title: "Senior Frontend Engineer",
        company: "Acme",
        tags: ["typescript", "react", "graphql", "remote"],
        descriptionText:
          "Build React and TypeScript interfaces, a design system and server components against a Postgres API.",
        location: "Remote",
        isRemote: true,
        workMode: "REMOTE",
        salaryMin: 95_000,
        salaryMax: 125_000,
        salaryCurrency: "EUR",
        publishedAt: new Date(Date.now() - 86_400_000),
        fingerprint: "match-fp-fe",
      },
      {
        id: JOB_NURSE,
        source: "JOBICY",
        sourceId: "match-nurse",
        url: "https://example.test/match-nurse",
        title: "Registered Nurse",
        company: "City Hospital",
        tags: ["nursing", "healthcare", "onsite"],
        descriptionText:
          "Provide bedside patient care on a twelve-hour night rotation in our cardiology ward.",
        location: "Leeds, United Kingdom",
        isRemote: false,
        workMode: "ONSITE",
        salaryMin: 30_000,
        salaryMax: 36_000,
        salaryCurrency: "EUR",
        publishedAt: new Date(Date.now() - 2 * 86_400_000),
        fingerprint: "match-fp-nurse",
      },
      {
        id: JOB_UNINDEXED,
        source: "REMOTEOK",
        sourceId: "match-unindexed",
        url: "https://example.test/match-unindexed",
        title: "Frontend Engineer",
        company: "Globex",
        tags: ["typescript", "react"],
        descriptionText: "A React role we have deliberately not indexed.",
        location: "Remote",
        isRemote: true,
        workMode: "REMOTE",
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: null,
        publishedAt: new Date(Date.now() - 3 * 86_400_000),
        fingerprint: "match-fp-unindexed",
      },
    ],
  });

  await indexJob(JOB_FRONTEND, { model });
  await indexJob(JOB_NURSE, { model });
  // JOB_UNINDEXED stays unindexed on purpose: on the free embedding tier that
  // is a normal state, and it must still be scored and ranked.
});

beforeEach(async () => {
  embeddings.available = true;
  await client.jobMatch.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
});

afterAll(wipe);

describe("profileVector", () => {
  it("turns what the profile says into one unit vector", async () => {
    const vector = await profileVector(PROFILE);

    expect(vector).toHaveLength(1_024);
    const norm = Math.sqrt(vector!.reduce((sum, value) => sum + value * value, 0));
    expect(norm).toBeCloseTo(1, 6);
  });

  it("is null when there is nothing written, or no model to read it", async () => {
    // Which is why scoring has to work without it.
    const empty = { headline: null, bio: null, skills: [], targetRoles: [] };
    expect(await profileVector(empty)).toBeNull();

    embeddings.available = false;
    clearEmbeddingCache();
    expect(await profileVector(PROFILE)).toBeNull();
  });
});

describe("jobSimilarities", () => {
  it("puts the frontend posting nearer the frontend profile than the nursing one", async () => {
    const vector = (await profileVector(PROFILE))!;
    const similarities = await jobSimilarities(vector, [JOB_FRONTEND, JOB_NURSE]);

    expect(similarities.get(JOB_FRONTEND)!).toBeGreaterThan(similarities.get(JOB_NURSE)!);
    for (const value of similarities.values()) {
      expect(value).toBeGreaterThanOrEqual(-1);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it("omits a posting that has no embedding, rather than scoring it zero", async () => {
    const vector = (await profileVector(PROFILE))!;
    const similarities = await jobSimilarities(vector, JOB_IDS);

    expect(similarities.has(JOB_UNINDEXED)).toBe(false);
  });

  it("returns nothing for an empty id list without touching the database", async () => {
    expect((await jobSimilarities([0.1], [])).size).toBe(0);
  });
});

describe("computeMatchesForUser", () => {
  it("writes a match per recent posting, with reasons and gaps", async () => {
    const summary = await computeMatchesForUser(USER);

    expect(summary).toMatchObject({ userId: USER, usedProfileVector: true });
    expect(summary.scored).toBeGreaterThanOrEqual(3);

    const matches = await client.jobMatch.findMany({
      where: { userId: USER, jobId: { in: JOB_IDS } },
      orderBy: { score: "desc" },
    });

    expect(matches).toHaveLength(3);
    expect(matches[0].jobId).toBe(JOB_FRONTEND);
    expect(matches[0].score).toBeGreaterThan(matches[2].score);

    // reasons is Json in the schema; it has to survive the round trip as the
    // shape the card reads.
    const reasons = matches[0].reasons as MatchReason[];
    expect(reasons.length).toBeGreaterThan(2);
    expect(reasons[0]).toMatchObject({
      kind: expect.any(String),
      detail: expect.any(String),
      weight: expect.any(Number),
    });

    const nurse = matches.find((match) => match.jobId === JOB_NURSE)!;
    expect(nurse.missingSkills).toContain("nursing");
  });

  it("ranks an unindexed posting on its deterministic signals", async () => {
    await computeMatchesForUser(USER);

    const unindexed = await client.jobMatch.findFirstOrThrow({
      where: { userId: USER, jobId: JOB_UNINDEXED },
    });
    const nurse = await client.jobMatch.findFirstOrThrow({
      where: { userId: USER, jobId: JOB_NURSE },
    });

    // No SEMANTIC reason, but still correctly above the nursing job.
    expect((unindexed.reasons as MatchReason[]).map((reason) => reason.kind)).not.toContain(
      "SEMANTIC",
    );
    expect(unindexed.score).toBeGreaterThan(nurse.score);
  });

  it("is idempotent: a second run updates in place", async () => {
    // The schedule is at-least-once, so a retry after a platform timeout is
    // normal and must not duplicate or fail on the unique constraint.
    await computeMatchesForUser(USER);
    const first = await client.jobMatch.findFirstOrThrow({
      where: { userId: USER, jobId: JOB_FRONTEND },
    });

    await computeMatchesForUser(USER);
    const matches = await client.jobMatch.findMany({ where: { userId: USER } });
    const again = matches.find((match) => match.jobId === JOB_FRONTEND)!;

    expect(matches).toHaveLength(3);
    expect(again.score).toBe(first.score);
    expect(again.computedAt.getTime()).toBeGreaterThanOrEqual(first.computedAt.getTime());
  });

  it("scores on the other parts when there is no embedding model", async () => {
    embeddings.available = false;
    await client.profile.create({
      data: {
        userId: OTHER,
        skills: ["nursing"],
        targetRoles: ["Registered Nurse"],
        location: "Leeds, United Kingdom",
        workMode: "ONSITE",
        industry: "healthcare",
        subIndustry: "nursing",
        onboardedAt: new Date(),
      },
    });

    const summary = await computeMatchesForUser(OTHER);
    expect(summary.usedProfileVector).toBe(false);
    expect(summary.written).toBeGreaterThan(0);

    const best = await client.jobMatch.findFirstOrThrow({
      where: { userId: OTHER, jobId: { in: JOB_IDS } },
      orderBy: { score: "desc" },
    });
    // Those alone are enough to prefer the nursing job.
    expect(best.jobId).toBe(JOB_NURSE);

    await client.jobMatch.deleteMany({ where: { userId: OTHER } });
    await client.profile.delete({ where: { userId: OTHER } });
  });

  it("does nothing for a user with no profile", async () => {
    // Onboarding is what fills the profile in; until then there is nothing to
    // match against, and inventing defaults would fabricate the match.
    const summary = await computeMatchesForUser(OTHER);

    expect(summary).toMatchObject({ scored: 0, written: 0, topScore: null });
    expect(await client.jobMatch.count({ where: { userId: OTHER } })).toBe(0);
  });

  it("ignores postings past the age window", async () => {
    const summary = await computeMatchesForUser(USER, { maxAgeDays: 0 });
    expect(summary.scored).toBe(0);
  });

  it("honours the per-user posting cap", async () => {
    const summary = await computeMatchesForUser(USER, { jobLimit: 1 });
    expect(summary.scored).toBe(1);
  });
});

describe("computeAllMatches", () => {
  it("scores every onboarded user", async () => {
    const result = await computeAllMatches({ maxAgeDays: 30 });

    expect(result.users).toBeGreaterThanOrEqual(1);
    expect(result.written).toBeGreaterThanOrEqual(3);
    expect(result.failed).toBe(0);
    expect(await client.jobMatch.count({ where: { userId: USER } })).toBeGreaterThanOrEqual(3);
  });

  it("stops when the run is aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(computeAllMatches({ signal: controller.signal })).rejects.toThrow();
  });
});
