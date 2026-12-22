import "server-only";

import type { AiFeature, JobSource } from "@/generated/prisma/enums";
import { client } from "@/lib/prisma";
import { checkHealth } from "@/server/health";
import { JOB_SOURCES } from "@/server/jobs/sources";

/**
 * What the admin page shows (task 7.2): the operator's view of the background
 * work that /api/health only summarises.
 *
 * Nothing here identifies a user. The AI section is aggregated by feature, and
 * the recent-failure list carries the feature, model and reason but no user id
 * or prompt: diagnosing a broken provider does not need to know whose request
 * it was.
 */

const RUNS_PER_SOURCE = 8;
const AI_WINDOW_MS = 24 * 60 * 60 * 1_000;
const RECENT_AI_FAILURES = 10;

export type IngestionHistory = {
  source: JobSource;
  minIntervalMs: number;
  runs: {
    id: string;
    status: string;
    startedAt: Date;
    finishedAt: Date | null;
    itemsSeen: number;
    itemsUpserted: number;
    itemsSkipped: number;
    error: string | null;
  }[];
};

export type AiFeatureUsage = {
  feature: AiFeature;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  avgLatencyMs: number | null;
  blocked: number;
  errors: number;
};

async function ingestionHistory(): Promise<IngestionHistory[]> {
  return Promise.all(
    JOB_SOURCES.map(async (adapter) => ({
      source: adapter.source,
      minIntervalMs: adapter.minIntervalMs,
      runs: await client.ingestionRun.findMany({
        where: { source: adapter.source },
        orderBy: { startedAt: "desc" },
        take: RUNS_PER_SOURCE,
      }),
    })),
  );
}

async function aiUsage(since: Date) {
  const window = { createdAt: { gte: since } };

  const [all, blocked, errors, recentFailures] = await Promise.all([
    client.aiRequestLog.groupBy({
      by: ["feature"],
      where: window,
      _count: { _all: true },
      _sum: { inputTokens: true, outputTokens: true },
      _avg: { latencyMs: true },
    }),
    client.aiRequestLog.groupBy({
      by: ["feature"],
      where: { ...window, blocked: true },
      _count: { _all: true },
    }),
    client.aiRequestLog.groupBy({
      by: ["feature"],
      where: { ...window, errorCode: { not: null } },
      _count: { _all: true },
    }),
    client.aiRequestLog.findMany({
      where: { ...window, OR: [{ blocked: true }, { errorCode: { not: null } }] },
      orderBy: { createdAt: "desc" },
      take: RECENT_AI_FAILURES,
      select: {
        id: true,
        feature: true,
        provider: true,
        model: true,
        byok: true,
        blocked: true,
        blockReason: true,
        errorCode: true,
        createdAt: true,
      },
    }),
  ]);

  const countBy = (rows: { feature: AiFeature; _count: { _all: number } }[]) =>
    new Map(rows.map((row) => [row.feature, row._count._all]));
  const blockedBy = countBy(blocked);
  const errorsBy = countBy(errors);

  const byFeature: AiFeatureUsage[] = all
    .map((row) => ({
      feature: row.feature,
      requests: row._count._all,
      inputTokens: row._sum.inputTokens ?? 0,
      outputTokens: row._sum.outputTokens ?? 0,
      avgLatencyMs: row._avg.latencyMs === null ? null : Math.round(row._avg.latencyMs),
      blocked: blockedBy.get(row.feature) ?? 0,
      errors: errorsBy.get(row.feature) ?? 0,
    }))
    .sort((a, b) => b.requests - a.requests);

  return { byFeature, recentFailures };
}

/**
 * The retrieval index. A chunk with no embedding is invisible to vector search
 * until `embeddings:repair` fills it in, so that count is the one to watch.
 * `embedding` is an Unsupported column, hence raw SQL.
 */
async function indexState() {
  const [[chunks], documents] = await Promise.all([
    client.$queryRaw<{ total: bigint; missing: bigint }[]>`
      SELECT count(*) AS total, count(*) FILTER (WHERE embedding IS NULL) AS missing
      FROM chunk`,
    client.document.groupBy({ by: ["kind"], _count: { _all: true } }),
  ]);

  return {
    chunks: Number(chunks?.total ?? 0),
    chunksMissingEmbedding: Number(chunks?.missing ?? 0),
    documentsByKind: documents
      .map((row) => ({ kind: row.kind, count: row._count._all }))
      .sort((a, b) => b.count - a.count),
  };
}

export async function getAdminOverview(now = new Date()) {
  const [health, ingestion, ai, index, users, jobs] = await Promise.all([
    checkHealth(now),
    ingestionHistory(),
    aiUsage(new Date(now.getTime() - AI_WINDOW_MS)),
    indexState(),
    client.user.count(),
    client.job.count(),
  ]);

  return { health, ingestion, ai, index, totals: { users, jobs } };
}

export type AdminOverview = Awaited<ReturnType<typeof getAdminOverview>>;
