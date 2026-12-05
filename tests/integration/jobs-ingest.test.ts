import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { client } from "@/lib/prisma";
import { ingestJobs, lastIngestionRuns } from "@/server/jobs/ingest";
import { fingerprint, type NormalizedJob } from "@/server/jobs/normalize";
import type { JobSourceAdapter } from "@/server/jobs/sources";
import { FeedError } from "@/server/jobs/sources/types";

/**
 * The ingester, against real Postgres.
 *
 * The adapters are fakes — no network — because what is being tested is
 * everything around the fetch: idempotency across runs, deduplication of a
 * posting cross-listed on two boards, the per-source interval the feeds' terms
 * demand, the retention sweep, and the `IngestionRun` row that makes "the jobs
 * page is empty" answerable.
 *
 * Both unique constraints on `Job` are involved here, and only a real database
 * enforces them.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

const USER = "ingest-user";

function job(overrides: Partial<NormalizedJob> & { sourceId: string }): NormalizedJob {
  const company = overrides.company ?? "Acme";
  const title = overrides.title ?? "Engineer";
  const location = overrides.location ?? "Berlin";

  return {
    source: "ARBEITNOW",
    url: `https://example.test/${overrides.sourceId}`,
    applyUrl: null,
    company,
    title,
    companyLogo: null,
    location,
    isRemote: false,
    workMode: null,
    employmentType: "FULL_TIME",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    tags: ["rust"],
    descriptionHtml: "<p>Work here.</p>",
    descriptionText: "Work here.",
    // Recent on purpose: a fixed date eventually drifts past the retention
    // window and the prune sweep then deletes the fixtures mid-test.
    publishedAt: new Date(Date.now() - 86_400_000),
    fingerprint: fingerprint({ company, title, location }),
    ...overrides,
  };
}

/** An adapter that serves fixed pages and records how often it was called. */
function fakeAdapter(
  overrides: Partial<JobSourceAdapter> & { source: JobSourceAdapter["source"] },
  pages: NormalizedJob[][] = [],
): JobSourceAdapter & { calls: number } {
  const adapter = {
    attribution: {
      name: "Fake",
      url: "https://example.test",
      requiresFollowedLink: false,
      applyMustUseSourceUrl: false,
      notice: "Listing from Fake",
    },
    minIntervalMs: 60 * 60 * 1_000,
    maxPages: pages.length || 1,
    retentionDays: 30,
    calls: 0,
    async fetchPage({ cursor }: { cursor: string | null }) {
      const index = cursor ? Number(cursor) : 0;
      adapter.calls++;
      return {
        jobs: pages[index] ?? [],
        skipped: 0,
        nextCursor: index + 1 < pages.length ? String(index + 1) : null,
      };
    },
    ...overrides,
  } as JobSourceAdapter & { calls: number };

  return adapter;
}

async function wipe() {
  await client.application.deleteMany({ where: { userId: USER } });
  await client.job.deleteMany({ where: { url: { startsWith: "https://example.test/" } } });
  await client.ingestionRun.deleteMany({});
  await client.user.deleteMany({ where: { id: USER } });
}

beforeEach(async () => {
  await wipe();
  await client.user.upsert({
    where: { id: USER },
    create: { id: USER, name: "Ingest", email: "ingest@jobgenie.local", updatedAt: new Date() },
    update: {},
  });
});

afterEach(wipe);
afterAll(wipe);

describe("ingestJobs", () => {
  it("writes the postings and records the run", async () => {
    const adapter = fakeAdapter({ source: "ARBEITNOW" }, [
      [job({ sourceId: "a1" }), job({ sourceId: "a2", title: "Designer" })],
    ]);

    const summary = await ingestJobs({ adapters: [adapter] });

    expect(summary.totals).toMatchObject({ seen: 2, upserted: 2, skipped: 0 });
    expect(await client.job.count({ where: { source: "ARBEITNOW" } })).toBe(2);

    const [run] = await lastIngestionRuns();
    expect(run).toMatchObject({
      source: "ARBEITNOW",
      status: "SUCCEEDED",
      itemsSeen: 2,
      itemsUpserted: 2,
    });
    expect(run.finishedAt).toBeInstanceOf(Date);
  });

  it("follows the cursor to the next page", async () => {
    const adapter = fakeAdapter({ source: "ARBEITNOW", maxPages: 3 }, [
      [job({ sourceId: "p1" })],
      [job({ sourceId: "p2", title: "Designer" })],
    ]);

    const summary = await ingestJobs({ adapters: [adapter] });

    expect(adapter.calls).toBe(2);
    expect(summary.totals.upserted).toBe(2);
  });

  it("stops at the adapter's page cap even when the feed offers more", async () => {
    const adapter = fakeAdapter({ source: "ARBEITNOW", maxPages: 1 }, [
      [job({ sourceId: "q1" })],
      [job({ sourceId: "q2", title: "Designer" })],
    ]);

    await ingestJobs({ adapters: [adapter] });
    expect(adapter.calls).toBe(1);
  });

  it("is idempotent: a second run updates rather than duplicating", async () => {
    const jobs = [job({ sourceId: "i1" }), job({ sourceId: "i2", title: "Designer" })];

    await ingestJobs({ adapters: [fakeAdapter({ source: "ARBEITNOW" }, [jobs])] });
    const first = await client.job.findFirstOrThrow({ where: { sourceId: "i1" } });

    await ingestJobs({ adapters: [fakeAdapter({ source: "ARBEITNOW" }, [jobs])], force: true });

    expect(await client.job.count({ where: { source: "ARBEITNOW" } })).toBe(2);
    const again = await client.job.findFirstOrThrow({ where: { sourceId: "i1" } });
    expect(again.id).toBe(first.id);
    expect(again.ingestedAt.getTime()).toBeGreaterThanOrEqual(first.ingestedAt.getTime());
  });

  it("picks up an edited posting on the next run", async () => {
    await ingestJobs({
      adapters: [fakeAdapter({ source: "ARBEITNOW" }, [[job({ sourceId: "e1" })]])],
    });

    await ingestJobs({
      adapters: [
        fakeAdapter({ source: "ARBEITNOW" }, [
          [job({ sourceId: "e1", salaryMin: 90_000, salaryCurrency: "EUR", isRemote: true })],
        ]),
      ],
      force: true,
    });

    const updated = await client.job.findFirstOrThrow({ where: { sourceId: "e1" } });
    expect(updated.salaryMin).toBe(90_000);
    expect(updated.isRemote).toBe(true);
  });

  it("skips a posting another board published first, keeping the original attribution", async () => {
    // The same job on two feeds: same company, title and location, different
    // ids. `fingerprint` is unique, so without this the second upsert would
    // fail the constraint and take the rest of the page with it.
    const shared = { company: "Acme", title: "Staff Engineer", location: "Berlin" };

    await ingestJobs({
      adapters: [fakeAdapter({ source: "ARBEITNOW" }, [[job({ sourceId: "x1", ...shared })]])],
    });

    const summary = await ingestJobs({
      adapters: [
        fakeAdapter({ source: "JOBICY" }, [[job({ sourceId: "y1", source: "JOBICY", ...shared })]]),
      ],
    });

    expect(summary.totals).toMatchObject({ upserted: 0, skipped: 1 });

    const rows = await client.job.findMany({ where: { company: "Acme", title: "Staff Engineer" } });
    expect(rows).toHaveLength(1);
    // Re-pointing the row at the second source would churn the attribution its
    // terms require, and the apply link with it.
    expect(rows[0].source).toBe("ARBEITNOW");
  });

  it("skips a posting duplicated inside one page", async () => {
    const twice = job({ sourceId: "d1" });
    const summary = await ingestJobs({
      adapters: [fakeAdapter({ source: "ARBEITNOW" }, [[twice, { ...twice, sourceId: "d2" }]])],
    });

    expect(summary.totals).toMatchObject({ upserted: 1, skipped: 1 });
  });

  it("refuses to run a source inside its minimum interval", async () => {
    // Remotive blocks excessive requests and advises at most four calls a day,
    // so this guard is what keeps API access.
    const adapter = fakeAdapter({ source: "REMOTIVE", minIntervalMs: 6 * 60 * 60 * 1_000 }, [
      [job({ sourceId: "r1", source: "REMOTIVE" })],
    ]);

    await ingestJobs({ adapters: [adapter] });
    const summary = await ingestJobs({ adapters: [adapter] });

    const [result] = summary.results;
    expect(result.status).toBe("SKIPPED");
    expect(result.nextAllowedAt).toBeInstanceOf(Date);
    // One fetch in total: the second run never called the feed.
    expect(adapter.calls).toBe(1);
    // And no second IngestionRun row, so a skip is not logged as a run.
    expect(await client.ingestionRun.count({ where: { source: "REMOTIVE" } })).toBe(1);
  });

  it("counts the interval from a failed run too", async () => {
    // A feed that errors must not be retried in a tight loop — that is exactly
    // what a rate limiter reacts to.
    const failing = fakeAdapter({
      source: "REMOTEOK",
      minIntervalMs: 60 * 60 * 1_000,
      async fetchPage() {
        throw new FeedError("REMOTEOK", "HTTP 429 Too Many Requests");
      },
    });

    await ingestJobs({ adapters: [failing] });
    const summary = await ingestJobs({ adapters: [failing] });

    expect(summary.results[0].status).toBe("SKIPPED");
  });

  it("records a failure and keeps the other sources running", async () => {
    const failing = fakeAdapter({
      source: "REMOTEOK",
      async fetchPage() {
        throw new FeedError("REMOTEOK", "HTTP 503 Service Unavailable");
      },
    });
    const working = fakeAdapter({ source: "ARBEITNOW" }, [[job({ sourceId: "w1" })]]);

    const summary = await ingestJobs({ adapters: [failing, working] });

    expect(summary.results.map((result) => result.status)).toEqual(["FAILED", "SUCCEEDED"]);
    expect(summary.totals.upserted).toBe(1);

    const runs = await lastIngestionRuns();
    const failed = runs.find((run) => run.source === "REMOTEOK");
    expect(failed?.status).toBe("FAILED");
    expect(failed?.error).toContain("503");
  });

  it("prunes postings past the source's retention window", async () => {
    const stale = job({
      sourceId: "old",
      publishedAt: new Date(Date.now() - 40 * 86_400_000),
    });
    const fresh = job({ sourceId: "new", title: "Designer" });

    await ingestJobs({
      adapters: [fakeAdapter({ source: "ARBEITNOW", retentionDays: 30 }, [[stale, fresh]])],
    });

    // Written, then swept in the same run.
    expect(await client.job.findFirst({ where: { sourceId: "old" } })).toBeNull();
    expect(await client.job.findFirst({ where: { sourceId: "new" } })).not.toBeNull();
  });

  it("keeps a stale posting somebody is using", async () => {
    const stale = job({ sourceId: "tracked", publishedAt: new Date(Date.now() - 40 * 86_400_000) });

    await ingestJobs({
      adapters: [fakeAdapter({ source: "ARBEITNOW" }, [[stale]])],
      skipPrune: true,
    });

    const row = await client.job.findFirstOrThrow({ where: { sourceId: "tracked" } });
    await client.application.create({
      data: { userId: USER, jobId: row.id, stage: "APPLIED", appliedAt: new Date() },
    });

    await ingestJobs({ adapters: [fakeAdapter({ source: "ARBEITNOW" }, [[stale]])], force: true });

    /**
     * `Application.jobId` is onDelete: SetNull, so pruning would not delete the
     * application — it would silently empty the link to the posting it was
     * about, which is worse than keeping a stale row.
     */
    expect(await client.job.findFirst({ where: { sourceId: "tracked" } })).not.toBeNull();
  });

  it("restricts a run to the requested sources", async () => {
    const one = fakeAdapter({ source: "ARBEITNOW" }, [[job({ sourceId: "s1" })]]);
    const two = fakeAdapter({ source: "JOBICY" }, [
      [job({ sourceId: "s2", source: "JOBICY", title: "Designer" })],
    ]);

    const summary = await ingestJobs({ adapters: [one, two], sources: ["JOBICY"] });

    expect(summary.results.map((result) => result.source)).toEqual(["JOBICY"]);
    expect(one.calls).toBe(0);
  });
});
