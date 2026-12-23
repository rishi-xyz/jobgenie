import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { client } from "@/lib/prisma";
import { getAdminOverview } from "@/server/admin/overview";

/**
 * The admin page's data (task 7.2), against real Postgres: the chunk count is
 * raw SQL over an Unsupported vector column, and the AI section merges three
 * groupBy queries, neither of which a mock would check.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

const USER = "admin-overview-user";
const NOW = new Date();
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

async function cleanup() {
  // The whole table, not just this user's rows: the counts below are global,
  // and other suites (e2e) leave rows whose user has since been deleted.
  await client.aiRequestLog.deleteMany({});
  await client.document.deleteMany({ where: { refId: { startsWith: "admin-overview-" } } });
  await client.ingestionRun.deleteMany({});
  await client.user.deleteMany({ where: { id: USER } });
}

beforeAll(async () => {
  await cleanup();
  await client.user.create({
    data: { id: USER, name: "Admin Overview", email: "ao@example.test" },
  });

  await client.ingestionRun.createMany({
    data: [
      {
        source: "ARBEITNOW",
        status: "FAILED",
        startedAt: minutesAgo(5),
        finishedAt: minutesAgo(4),
        error: "HTTP 429 from upstream",
      },
      {
        source: "ARBEITNOW",
        status: "SUCCEEDED",
        startedAt: minutesAgo(65),
        finishedAt: minutesAgo(64),
        itemsSeen: 40,
        itemsUpserted: 3,
      },
    ],
  });

  const base = { userId: USER, provider: "OPENROUTER", model: "test-model" } as const;
  await client.aiRequestLog.createMany({
    data: [
      { ...base, feature: "RESUME_ROAST", inputTokens: 100, outputTokens: 50, latencyMs: 200 },
      { ...base, feature: "RESUME_ROAST", inputTokens: 300, outputTokens: 150, latencyMs: 400 },
      { ...base, feature: "RESUME_ROAST", blocked: true, blockReason: "injection" },
      { ...base, feature: "QUIZ_GENERATE", errorCode: "rate_limited" },
      // Outside the 24h window: must not be counted.
      { ...base, feature: "QUIZ_GENERATE", createdAt: new Date(NOW.getTime() - 25 * 3_600_000) },
    ],
  });

  const doc = await client.document.create({
    data: { kind: "JOB", refId: "admin-overview-job", title: "Job", contentHash: "h" },
  });
  await client.chunk.createMany({
    data: [0, 1].map((position) => ({
      documentId: doc.id,
      position,
      text: "chunk",
      tokenCount: 1,
    })),
  });
});

afterAll(async () => {
  await cleanup();
  await client.$disconnect();
});

describe("getAdminOverview", () => {
  it("lists each feed's runs newest first, with the error text", async () => {
    const { ingestion } = await getAdminOverview(NOW);
    const arbeitnow = ingestion.find((row) => row.source === "ARBEITNOW")!;

    expect(arbeitnow.runs.map((run) => run.status)).toEqual(["FAILED", "SUCCEEDED"]);
    expect(arbeitnow.runs[0].error).toBe("HTTP 429 from upstream");
    expect(ingestion.find((row) => row.source === "REMOTIVE")!.runs).toEqual([]);
  });

  it("aggregates AI requests by feature within the last 24 hours", async () => {
    const { ai } = await getAdminOverview(NOW);
    const roast = ai.byFeature.find((row) => row.feature === "RESUME_ROAST")!;
    const quiz = ai.byFeature.find((row) => row.feature === "QUIZ_GENERATE")!;

    expect(roast).toMatchObject({
      requests: 3,
      inputTokens: 400,
      outputTokens: 200,
      avgLatencyMs: 300,
      blocked: 1,
      errors: 0,
    });
    expect(quiz).toMatchObject({ requests: 1, errors: 1, blocked: 0 });
  });

  it("lists recent failures without identifying the user", async () => {
    const { ai } = await getAdminOverview(NOW);

    expect(ai.recentFailures).toHaveLength(2);
    for (const row of ai.recentFailures) expect(row).not.toHaveProperty("userId");
  });

  it("counts chunks with no embedding", async () => {
    const { index } = await getAdminOverview(NOW);

    expect(index.chunksMissingEmbedding).toBeGreaterThanOrEqual(2);
    expect(index.chunks).toBeGreaterThanOrEqual(index.chunksMissingEmbedding);
    expect(index.documentsByKind.find((row) => row.kind === "JOB")?.count).toBeGreaterThanOrEqual(
      1,
    );
  });

  it("reports the feeds as degraded when one is failing", async () => {
    const { health } = await getAdminOverview(NOW);
    expect(health.status).toBe("degraded");
    expect(health.database.ok).toBe(true);
  });
});
