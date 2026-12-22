import "server-only";

import type { IngestionStatus, JobSource } from "@/generated/prisma/enums";
import { client } from "@/lib/prisma";
import { lastIngestionRuns } from "@/server/jobs/ingest";
import { JOB_SOURCES } from "@/server/jobs/sources";

/**
 * What /api/health reports (task 7.2).
 *
 * Two questions, kept apart on purpose:
 *
 *  - **Can this process serve requests?** Only the database decides that. It
 *    sets the HTTP status, so a container healthcheck or a load balancer gets
 *    a 503 exactly when restarting or routing away would help.
 *  - **Is the background work keeping up?** A failing job feed makes the app
 *    `degraded`, but it still answers 200: restarting a web container does not
 *    fix Remotive's rate limit, and a healthcheck that says otherwise turns one
 *    flaky feed into a restart loop.
 */

/** A feed whose latest run is older than this is stale. The scheduler runs every 3h. */
export const STALE_AFTER_MS = 12 * 60 * 60 * 1_000;

/**
 * A run still `RUNNING` after this was cut off. The cron route's maxDuration
 * is five minutes, so nothing legitimate is still running at fifteen.
 */
export const STUCK_AFTER_MS = 15 * 60 * 1_000;

const DB_TIMEOUT_MS = 2_000;

export type SourceHealth = {
  source: JobSource;
  /** `NEVER` when the source has no run on record. */
  status: IngestionStatus | "NEVER";
  startedAt: string | null;
  finishedAt: string | null;
  ok: boolean;
};

export type HealthReport = {
  status: "ok" | "degraded" | "down";
  checkedAt: string;
  database: { ok: boolean; latencyMs: number | null };
  ingestion: SourceHealth[] | null;
};

type RunRow = {
  source: JobSource;
  status: IngestionStatus;
  startedAt: Date;
  finishedAt: Date | null;
};

/**
 * Judges each configured feed by its latest run. Pure, so the thresholds are
 * tested without a database.
 *
 * Error text is deliberately dropped: the endpoint is public, and a feed's
 * error can carry an upstream URL or response body. The admin page shows it.
 */
export function assessIngestion(
  runs: RunRow[],
  now: Date,
  sources: JobSource[] = JOB_SOURCES.map((adapter) => adapter.source),
): SourceHealth[] {
  const latest = new Map(runs.map((run) => [run.source, run]));

  return sources.map((source) => {
    const run = latest.get(source);
    if (!run) return { source, status: "NEVER", startedAt: null, finishedAt: null, ok: false };

    const age = now.getTime() - run.startedAt.getTime();
    const ok =
      run.status === "SUCCEEDED"
        ? age <= STALE_AFTER_MS
        : run.status === "RUNNING"
          ? age <= STUCK_AFTER_MS
          : false;

    return {
      source,
      status: run.status,
      startedAt: run.startedAt.toISOString(),
      finishedAt: run.finishedAt?.toISOString() ?? null,
      ok,
    };
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function checkHealth(now = new Date()): Promise<HealthReport> {
  const started = performance.now();
  let database: HealthReport["database"];
  try {
    await withTimeout(client.$queryRaw`SELECT 1`, DB_TIMEOUT_MS);
    database = { ok: true, latencyMs: Math.round(performance.now() - started) };
  } catch {
    database = { ok: false, latencyMs: null };
  }

  // No database, no run history: report the outage rather than a guess.
  if (!database.ok) {
    return { status: "down", checkedAt: now.toISOString(), database, ingestion: null };
  }

  let ingestion: SourceHealth[] | null;
  try {
    ingestion = assessIngestion(await lastIngestionRuns(), now);
  } catch {
    ingestion = null;
  }

  const status = ingestion?.every((source) => source.ok) ? "ok" : "degraded";
  return { status, checkedAt: now.toISOString(), database, ingestion };
}
