import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { client } from "@/lib/prisma";
import { QuotaExceededError } from "@/server/ai/errors";
import type { IndustryInsightsOutput } from "@/server/ai/prompts/industry-insights";

/**
 * The scheduled insight refresh, against real Postgres.
 *
 * The model call is mocked; the question under test is **whose quota pays**.
 * A scheduled run has no signed-in user, so the alternatives were a system
 * account that bypasses metering or a real user. It charges a real user — the
 * people whose profile points at the slug, one of whom is about to read it —
 * and that choice has consequences worth pinning down: a user who is out of
 * tokens must not stall a slug that others share, a slug nobody is attached to
 * must not be generated at all, and a fresh row must not be regenerated.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

const runStructured = vi.fn();
vi.mock("@/server/ai/run", () => ({ runStructured }));

// Indexing is a separate concern with its own failure mode; the refresh only
// has to survive it failing.
const indexIndustryInsight = vi.fn();
vi.mock("@/server/rag/indexer", () => ({ indexIndustryInsight }));

const { refreshStaleInsights } = await import("@/server/insights/refresh");

const SLUG = "refresh-test-industry";
const USERS = ["refresh-user-a", "refresh-user-b"];

const INSIGHTS: IndustryInsightsOutput = {
  salaryRanges: [
    { role: "Engineer", min: 80_000, max: 120_000, median: 100_000, location: "Remote" },
    { role: "Senior Engineer", min: 120_000, max: 160_000, median: 140_000, location: "Remote" },
    { role: "Staff Engineer", min: 160_000, max: 200_000, median: 180_000, location: "Remote" },
  ],
  growthRate: 7.5,
  demandLevel: "HIGH",
  topSkills: ["Rust", "Postgres", "Kubernetes"],
  marketOutlook: "POSITIVE",
  keyTrends: ["More remote roles", "AI tooling", "Platform teams"],
  recommendedSkills: ["Rust", "pgvector", "Terraform"],
};

async function seedInsight(nextUpdate: Date) {
  await client.industryInsight.upsert({
    where: { slug: SLUG },
    create: {
      slug: SLUG,
      salaryRanges: [] as never,
      growthRate: 1,
      demandLevel: "LOW",
      topSkills: ["old"],
      marketOutlook: "NEUTRAL",
      keyTrends: ["old"],
      recommendedSkills: ["old"],
      lastUpdated: new Date(0),
      nextUpdate,
    },
    update: { nextUpdate },
  });
}

async function attach(userIds: string[]) {
  for (const [index, userId] of userIds.entries()) {
    await client.user.upsert({
      where: { id: userId },
      create: {
        id: userId,
        name: userId,
        email: `${userId}@jobgenie.local`,
        updatedAt: new Date(),
      },
      update: {},
    });
    await client.profile.upsert({
      where: { userId },
      create: { userId, industry: "Tech", industrySlug: SLUG, onboardedAt: new Date() },
      update: { industrySlug: SLUG },
    });
    // Distinct updatedAt, so "most recently updated first" is deterministic.
    await client.profile.update({
      where: { userId },
      data: { updatedAt: new Date(Date.now() - index * 60_000) },
    });
  }
}

async function wipe() {
  await client.profile.deleteMany({ where: { userId: { in: USERS } } });
  await client.user.deleteMany({ where: { id: { in: USERS } } });
  await client.industryInsight.deleteMany({ where: { slug: SLUG } });
}

beforeEach(async () => {
  await wipe();
  runStructured.mockResolvedValue({ object: INSIGHTS });
  indexIndustryInsight.mockResolvedValue({ documentId: "doc", status: "updated" });
});

afterEach(async () => {
  vi.clearAllMocks();
  await wipe();
});

afterAll(wipe);

describe("refreshStaleInsights", () => {
  it("regenerates a stale insight and moves its nextUpdate a week out", async () => {
    await seedInsight(new Date(Date.now() - 86_400_000));
    await attach([USERS[0]]);

    const result = await refreshStaleInsights();

    expect(result).toMatchObject({ refreshed: 1, failed: 0 });

    const row = await client.industryInsight.findUniqueOrThrow({ where: { slug: SLUG } });
    expect(row.demandLevel).toBe("HIGH");
    expect(row.topSkills).toEqual(["Rust", "Postgres", "Kubernetes"]);
    expect(row.nextUpdate.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    expect(row.lastUpdated.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it("charges the attached user, since a scheduled run has no signed-in one", async () => {
    await seedInsight(new Date(Date.now() - 86_400_000));
    await attach([USERS[0]]);

    await refreshStaleInsights();

    expect(runStructured).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USERS[0], feature: "INDUSTRY_INSIGHTS" }),
    );
  });

  it("leaves a fresh insight alone", async () => {
    // The task has to be cheap to run often and safe to retry.
    await seedInsight(new Date(Date.now() + 86_400_000));
    await attach([USERS[0]]);

    expect(await refreshStaleInsights()).toMatchObject({ refreshed: 0, skipped: 0, failed: 0 });
    expect(runStructured).not.toHaveBeenCalled();
  });

  it("does not generate an insight nobody is attached to", async () => {
    // There is no one to generate it for, and it would be the one model call in
    // the system that nothing accounts for.
    await seedInsight(new Date(Date.now() - 86_400_000));

    const result = await refreshStaleInsights();

    expect(result).toMatchObject({ refreshed: 0, skipped: 1, failed: 0 });
    expect(result.slugs[0]).toMatchObject({ status: "skipped", reason: "no profile attached" });
    expect(runStructured).not.toHaveBeenCalled();
  });

  it("falls through to another attached user when the first is out of tokens", async () => {
    await seedInsight(new Date(Date.now() - 86_400_000));
    await attach(USERS);

    runStructured.mockRejectedValueOnce(
      new QuotaExceededError({
        used: 10_000,
        limit: 10_000,
        requested: 500,
        resetsAt: new Date(Date.now() + 3_600_000),
      }),
    );

    const result = await refreshStaleInsights();

    expect(result.refreshed).toBe(1);
    expect(runStructured).toHaveBeenCalledTimes(2);
    expect(runStructured.mock.calls[1][0]).toMatchObject({ userId: USERS[1] });
  });

  it("does not retry another user for a failure that is not about quota", async () => {
    // No provider configured, a safety block, the model down — all of these
    // fail for the next user too, and retrying just bills ten people for the
    // same error.
    await seedInsight(new Date(Date.now() - 86_400_000));
    await attach(USERS);

    runStructured.mockRejectedValue(new Error("no provider configured"));

    const result = await refreshStaleInsights();

    expect(result).toMatchObject({ refreshed: 0, failed: 1 });
    expect(result.slugs[0]).toMatchObject({ status: "failed", reason: "no provider configured" });
    expect(runStructured).toHaveBeenCalledTimes(1);

    // The stale row is still there, untouched: stale data beats no data.
    const row = await client.industryInsight.findUniqueOrThrow({ where: { slug: SLUG } });
    expect(row.demandLevel).toBe("LOW");
  });

  it("re-indexes the refreshed row, and survives indexing failing", async () => {
    await seedInsight(new Date(Date.now() - 86_400_000));
    await attach([USERS[0]]);

    indexIndustryInsight.mockRejectedValue(new Error("no embedding model configured"));

    // A refreshed row whose chunks still hold last week's numbers would ground
    // answers in data the dashboard no longer shows — but a missing embedding
    // model must not make the refresh itself fail.
    expect(await refreshStaleInsights()).toMatchObject({ refreshed: 1, failed: 0 });
    expect(indexIndustryInsight).toHaveBeenCalledWith(SLUG);
  });

  it("stops when the run is aborted", async () => {
    await seedInsight(new Date(Date.now() - 86_400_000));
    await attach([USERS[0]]);

    const controller = new AbortController();
    controller.abort();

    await expect(refreshStaleInsights({ signal: controller.signal })).rejects.toThrow();
    expect(runStructured).not.toHaveBeenCalled();
  });
});
