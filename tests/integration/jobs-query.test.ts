import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { client } from "@/lib/prisma";
import { getJobDetail, listJobs, popularTags } from "@/server/jobs/query";

/**
 * The job board's reads, against real Postgres.
 *
 * Every interesting part of this is SQL that Prisma cannot express: full-text
 * search over a generated `tsvector` column, a LEFT JOIN onto the user's own
 * match and application rows, facet counts that deliberately ignore one filter,
 * and `NULLS LAST` ordering so unscored postings do not float to the top of a
 * list whose whole promise is "best first". None of that can be tested with a
 * mocked client.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

const USER = "query-user";
const OTHER = "query-user-other";

const JOB_RUST = "query-job-rust";
const JOB_REACT = "query-job-react";
const JOB_NURSE = "query-job-nurse";
const JOB_FRESH = "query-job-fresh";
const JOB_IDS = [JOB_RUST, JOB_REACT, JOB_NURSE, JOB_FRESH];

async function wipe() {
  await client.application.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.jobMatch.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.job.deleteMany({ where: { id: { in: JOB_IDS } } });
  await client.user.deleteMany({ where: { id: { in: [USER, OTHER] } } });
}

beforeAll(async () => {
  await wipe();

  await client.user.createMany({
    data: [
      { id: USER, name: "Query", email: "query@jobgenie.local", updatedAt: new Date() },
      { id: OTHER, name: "Other", email: "query-other@jobgenie.local", updatedAt: new Date() },
    ],
  });

  await client.job.createMany({
    data: [
      {
        id: JOB_RUST,
        source: "ARBEITNOW",
        sourceId: "q-rust",
        url: "https://example.test/q-rust",
        title: "Senior Rust Engineer",
        company: "Ferrous",
        tags: ["Rust", "Tokio", "remote"],
        descriptionText: "Build low-latency services in Rust with Tokio and Postgres.",
        location: "Berlin, Germany",
        isRemote: true,
        workMode: "REMOTE",
        employmentType: "FULL_TIME",
        salaryMin: 90_000,
        salaryMax: 120_000,
        salaryCurrency: "EUR",
        publishedAt: new Date(Date.now() - 5 * 86_400_000),
        fingerprint: "q-fp-rust",
      },
      {
        id: JOB_REACT,
        source: "REMOTIVE",
        sourceId: "q-react",
        url: "https://example.test/q-react",
        title: "React Developer",
        company: "Pixel",
        tags: ["React", "TypeScript"],
        descriptionText: "Ship interfaces in React and TypeScript.",
        location: "Remote",
        isRemote: true,
        workMode: "REMOTE",
        employmentType: "CONTRACT",
        salaryMin: null,
        salaryMax: 60_000,
        salaryCurrency: "EUR",
        publishedAt: new Date(Date.now() - 10 * 86_400_000),
        fingerprint: "q-fp-react",
      },
      {
        id: JOB_NURSE,
        source: "JOBICY",
        sourceId: "q-nurse",
        url: "https://example.test/q-nurse",
        title: "Registered Nurse",
        company: "City Hospital",
        tags: ["nursing"],
        descriptionText: "Bedside care on the cardiology ward.",
        location: "Leeds, United Kingdom",
        isRemote: false,
        workMode: "ONSITE",
        employmentType: "PART_TIME",
        salaryMin: 30_000,
        salaryMax: 36_000,
        salaryCurrency: "GBP",
        publishedAt: new Date(Date.now() - 20 * 86_400_000),
        fingerprint: "q-fp-nurse",
      },
      {
        id: JOB_FRESH,
        source: "REMOTEOK",
        sourceId: "q-fresh",
        url: "https://example.test/q-fresh",
        title: "Platform Engineer",
        company: "Ferrous",
        tags: ["Kubernetes", "Terraform"],
        descriptionText: "Run the platform. Kubernetes, Terraform, on-call.",
        location: "Remote",
        isRemote: true,
        workMode: "REMOTE",
        employmentType: "FULL_TIME",
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: null,
        // Today, and deliberately never scored: that is the state of every
        // posting ingested since the last matches:compute run.
        publishedAt: new Date(),
        fingerprint: "q-fp-fresh",
      },
    ],
  });
});

beforeEach(async () => {
  await client.application.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.jobMatch.deleteMany({ where: { userId: { in: [USER, OTHER] } } });

  await client.jobMatch.createMany({
    data: [
      {
        userId: USER,
        jobId: JOB_RUST,
        score: 82,
        reasons: [
          { kind: "SKILLS", detail: "Matches 2 of your skills: Rust, Postgres", weight: 40 },
        ],
        missingSkills: ["Tokio"],
      },
      {
        userId: USER,
        jobId: JOB_REACT,
        score: 51,
        reasons: [{ kind: "ROLE", detail: "The title is not one of your target roles", weight: 0 }],
        missingSkills: [],
      },
      {
        userId: USER,
        jobId: JOB_NURSE,
        score: 11,
        reasons: [],
        missingSkills: ["nursing"],
      },
      // Another user's match on the same posting, to prove the join is scoped.
      { userId: OTHER, jobId: JOB_RUST, score: 99, reasons: [], missingSkills: [] },
    ],
  });
});

afterAll(wipe);

function ids(page: Awaited<ReturnType<typeof listJobs>>) {
  return page.jobs.map((job) => job.id);
}

describe("listJobs", () => {
  it("orders by match score, with unscored postings last", async () => {
    /**
     * NULLS LAST is the whole point. The freshest posting has no score yet,
     * and Postgres sorts NULLs first in a DESC order by default — which would
     * put the newest, least-understood postings at the top of the list.
     */
    const page = await listJobs(USER, { tags: ["rust", "react", "nursing", "kubernetes"] });

    expect(ids(page).slice(0, 3)).toEqual([JOB_RUST, JOB_REACT, JOB_NURSE]);
    expect(ids(page).at(-1)).toBe(JOB_FRESH);
    expect(page.jobs.at(-1)!.score).toBeNull();
  });

  it("joins only this user's match and application", async () => {
    // The other user scored the same posting at 99.
    const page = await listJobs(USER, { tags: ["rust"] });

    expect(page.jobs[0].score).toBe(82);
    expect(page.jobs[0].missingSkills).toEqual(["Tokio"]);
    expect(page.jobs[0].applicationId).toBeNull();

    const other = await listJobs(OTHER, { tags: ["rust"] });
    expect(other.jobs[0].score).toBe(99);
  });

  it("reports an unscored posting as null rather than zero", async () => {
    // Number(null) is 0, which renders as "0% match" — "we checked, and you
    // are a terrible fit" — for a posting nobody has scored at all.
    const page = await listJobs(USER, { tags: ["kubernetes"] });

    expect(page.jobs[0].score).toBeNull();
    expect(page.jobs[0].reasons).toEqual([]);
  });

  it("searches the full-text index", async () => {
    const page = await listJobs(USER, { q: "tokio" });
    expect(ids(page)).toEqual([JOB_RUST]);

    // The vector covers the description, not just the title.
    expect(ids(await listJobs(USER, { q: "cardiology" }))).toEqual([JOB_NURSE]);
  });

  it("survives punctuation a user would actually type", async () => {
    /**
     * `to_tsquery` raises a syntax error on these, which would be a 500 on a
     * search box. `websearch_to_tsquery` takes them as prose.
     */
    for (const q of ["c++", "senior (remote)", "rust OR react", '"registered nurse"', "!!!"]) {
      await expect(listJobs(USER, { q })).resolves.toBeDefined();
    }
  });

  it("ranks by relevance when asked", async () => {
    const page = await listJobs(USER, { q: "rust" }, { sort: "relevance" });
    expect(ids(page)[0]).toBe(JOB_RUST);
  });

  it("falls back to recency when relevance has no query", async () => {
    // ts_rank_cd of an empty tsquery is 0 for every row, so the planner's
    // order would otherwise leak through as the user-visible one.
    const page = await listJobs(USER, { tags: ["rust", "kubernetes"] }, { sort: "relevance" });
    expect(ids(page)[0]).toBe(JOB_FRESH);
  });

  it("sorts by recency and by salary", async () => {
    const recent = await listJobs(USER, { tags: ["rust", "kubernetes"] }, { sort: "recent" });
    expect(ids(recent)).toEqual([JOB_FRESH, JOB_RUST]);

    const paid = await listJobs(
      USER,
      { tags: ["rust", "react", "kubernetes"] },
      { sort: "salary" },
    );
    // The unpaid posting goes last, not first.
    expect(ids(paid)).toEqual([JOB_RUST, JOB_REACT, JOB_FRESH]);
  });

  it("filters on remote, source, employment type and tags", async () => {
    expect(ids(await listJobs(USER, { remote: true, tags: ["nursing", "rust"] }))).toEqual([
      JOB_RUST,
    ]);
    expect(ids(await listJobs(USER, { sources: ["JOBICY"] }))).toEqual([JOB_NURSE]);
    expect(ids(await listJobs(USER, { employmentTypes: ["PART_TIME"] }))).toEqual([JOB_NURSE]);
    // Case-insensitively: the feeds send "React", "react" and "REACT".
    expect(ids(await listJobs(USER, { tags: ["REACT"] }))).toEqual([JOB_REACT]);
  });

  it("filters on salary against the ceiling", async () => {
    // "up to €60k" must not pass a €90k filter; "€90-120k" must.
    const page = await listJobs(USER, { salaryMin: 90_000, tags: ["rust", "react"] });
    expect(ids(page)).toEqual([JOB_RUST]);
  });

  it("filters on how recently a posting appeared", async () => {
    const page = await listJobs(USER, { postedWithinDays: 7 });
    expect(ids(page).sort()).toEqual([JOB_FRESH, JOB_RUST].sort());
  });

  it("filters on score, which excludes unscored postings", async () => {
    const page = await listJobs(USER, { minScore: 60 });
    expect(ids(page)).toEqual([JOB_RUST]);
  });

  it("filters on saved postings", async () => {
    const application = await client.application.create({
      data: { userId: USER, jobId: JOB_NURSE, stage: "APPLIED", appliedAt: new Date() },
      select: { id: true },
    });

    const page = await listJobs(USER, { savedOnly: true });

    expect(ids(page)).toEqual([JOB_NURSE]);
    expect(page.jobs[0].applicationId).toBe(application.id);
    expect(page.jobs[0].applicationStage).toBe("APPLIED");

    // And it is another user's business only.
    expect(ids(await listJobs(OTHER, { savedOnly: true }))).toEqual([]);
  });

  it("paginates, and reports a total independent of the page", async () => {
    const first = await listJobs(USER, {}, { pageSize: 2, page: 1 });
    const second = await listJobs(USER, {}, { pageSize: 2, page: 2 });

    expect(first.jobs).toHaveLength(2);
    expect(first.total).toBeGreaterThanOrEqual(4);
    expect(first.pages).toBeGreaterThanOrEqual(2);
    // No overlap: the OFFSET is applied after the same ORDER BY.
    expect(ids(first).some((id) => ids(second).includes(id))).toBe(false);
  });

  it("clamps absurd pagination instead of trusting the URL", async () => {
    const page = await listJobs(USER, {}, { pageSize: 10_000, page: -5 });
    expect(page.pageSize).toBe(100);
    expect(page.page).toBe(1);
  });

  it("counts facets ignoring the source filter, but not the others", async () => {
    /**
     * A chip has to show how many postings it *would* bring back while it is
     * switched off, or it reads as 0 and nobody clicks it. Everything else in
     * the filter set still applies, or the numbers contradict the list.
     */
    const page = await listJobs(USER, { sources: ["JOBICY"], remote: false });

    expect(ids(page)).toEqual([JOB_NURSE]);
    const sources = page.bySource.map((row) => row.source).sort();
    expect(sources).toEqual(["ARBEITNOW", "JOBICY", "REMOTEOK", "REMOTIVE"]);

    const remoteOnly = await listJobs(USER, { remote: true });
    expect(remoteOnly.bySource.map((row) => row.source)).not.toContain("JOBICY");
  });

  it("returns an empty page rather than failing on filters nothing matches", async () => {
    const page = await listJobs(USER, { q: "xylophone", remote: true, minScore: 99 });

    expect(page.jobs).toEqual([]);
    expect(page.total).toBe(0);
    expect(page.pages).toBe(1);
  });
});

describe("getJobDetail", () => {
  it("returns the posting with this user's match and gaps", async () => {
    const detail = await getJobDetail(JOB_RUST, USER);

    expect(detail).toMatchObject({
      id: JOB_RUST,
      title: "Senior Rust Engineer",
      score: 82,
      missingSkills: ["Tokio"],
      applicationId: null,
    });
    expect(detail!.descriptionText).toContain("Tokio");
    expect(detail!.reasons[0].detail).toContain("Matches 2 of your skills");
  });

  it("lists other postings at the same company", async () => {
    const detail = await getJobDetail(JOB_RUST, USER);

    // Both JOB_RUST and JOB_FRESH are at "Ferrous".
    expect(detail!.alsoAtCompany.map((job) => job.id)).toEqual([JOB_FRESH]);
  });

  it("reports the user's application when there is one", async () => {
    await client.application.create({
      data: { userId: USER, jobId: JOB_RUST, stage: "INTERVIEW" },
    });

    const detail = await getJobDetail(JOB_RUST, USER);
    expect(detail!.applicationStage).toBe("INTERVIEW");

    // Another user sees their own absence of one.
    expect((await getJobDetail(JOB_RUST, OTHER))!.applicationStage).toBeNull();
  });

  it("is null for a posting that no longer exists", async () => {
    // Retention prunes postings, and a bookmarked URL outlives them.
    expect(await getJobDetail("no-such-job", USER)).toBeNull();
  });
});

describe("popularTags", () => {
  it("returns lowercased tags with counts", async () => {
    const tags = await popularTags(5);

    expect(tags.length).toBeLessThanOrEqual(5);
    for (const { tag, count } of tags) {
      expect(tag).toBe(tag.toLowerCase());
      expect(count).toBeGreaterThan(2);
    }
  });
});
