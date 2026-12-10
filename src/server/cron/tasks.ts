import "server-only";

import { log } from "@/lib/logger";
import { computeAllMatches } from "@/server/jobs/compute";
import { ingestJobs, pruneStaleJobs } from "@/server/jobs/ingest";
import { backfill, repairMissingEmbeddings } from "@/server/rag/indexer";
import { refreshStaleInsights } from "@/server/insights/refresh";
import { buildDigestsForActiveIndustries } from "@/server/learning/digest";
import { sweepStaleSessions } from "@/server/interview/session";

/**
 * The scheduled work, as a registry.
 *
 * Everything here used to be done on the request path, which is why the
 * dashboard could spend thirty seconds generating industry insights while a
 * user waited, and why nothing ever embedded a job posting.
 *
 * Two rules shape the registry.
 *
 * **A task is registered only when it is implemented.** A task that answers
 * "not implemented" is worse than a 404: the scheduler reports success, the
 * dashboard shows a green run, and nothing happened. `digest:build` arrived
 * with the feature it belongs to, in 5.6.
 *
 * **Every task is bounded and idempotent.** Each one can be killed halfway and
 * run again — the schedule is at-least-once, not exactly-once, and a retry
 * after a platform timeout is normal. `maxDurationMs` is what the task is
 * budgeted for, so a run can be cut off deliberately rather than by the
 * platform's own limit.
 */

const logger = log("cron");

export type CronTaskName =
  | "jobs:ingest"
  | "jobs:prune"
  | "embeddings:backfill"
  | "embeddings:repair"
  | "matches:compute"
  | "insights:refresh"
  | "digest:build"
  | "interviews:sweep";

export type CronTask = {
  name: CronTaskName;
  description: string;
  /** What the task is budgeted for. Crossed, the run is aborted, not failed. */
  maxDurationMs: number;
  run: (context: { signal: AbortSignal }) => Promise<Record<string, unknown>>;
};

export const CRON_TASKS: Record<CronTaskName, CronTask> = {
  "jobs:ingest": {
    name: "jobs:ingest",
    description:
      "Fetch every job feed that is outside its minimum interval, then prune its source.",
    maxDurationMs: 4 * 60_000,
    async run({ signal }) {
      const summary = await ingestJobs({ signal });
      return {
        totals: summary.totals,
        sources: summary.results.map((result) => ({
          source: result.source,
          status: result.status,
          upserted: result.upserted,
          skipped: result.skipped,
          pruned: result.pruned,
          ...(result.error ? { error: result.error } : {}),
        })),
      };
    },
  },

  "jobs:prune": {
    name: "jobs:prune",
    description: "Drop postings past each source's retention window, fetching nothing.",
    maxDurationMs: 60_000,
    async run() {
      return { ...(await pruneStaleJobs()) };
    },
  },

  "embeddings:backfill": {
    name: "embeddings:backfill",
    description: "Embed and index documents whose content changed, a bounded slice at a time.",
    maxDurationMs: 5 * 60_000,
    async run({ signal }) {
      /**
       * The limit is the point. The Workers AI free tier is 10,000 neurons a
       * **day, account-wide**, so a backfill that indexed every posting a feed
       * returned would spend the whole budget in one run and leave the users'
       * own cover letters unserved. 200 documents a run, every few hours,
       * converges within a day and leaves headroom.
       */
      return { ...(await backfill({ limit: 200, signal })) };
    },
  },

  "embeddings:repair": {
    name: "embeddings:repair",
    description: "Re-embed chunks whose vector is missing after a partial failure.",
    maxDurationMs: 2 * 60_000,
    async run({ signal }) {
      /**
       * `chunk.embedding` is written by raw SQL after the rows are created, so
       * a process killed between the two leaves chunks that exist, are
       * searchable by text, and are invisible to vector search. Nothing else
       * notices: retrieval just quietly returns less.
       */
      return { ...(await repairMissingEmbeddings({ limit: 300, signal })) };
    },
  },

  "matches:compute": {
    name: "matches:compute",
    description: "Score every onboarded user's profile and resume against recent postings.",
    maxDurationMs: 5 * 60_000,
    async run({ signal }) {
      /**
       * Scheduled rather than computed per request, because the useful
       * ordering is "best matches first" across every recent posting — which
       * cannot be paginated out of a function that only scores the page it is
       * showing. It costs no model calls: the one learned signal is the
       * embedding similarity, already paid for at indexing time.
       */
      return { ...(await computeAllMatches({ signal })) };
    },
  },

  "insights:refresh": {
    name: "insights:refresh",
    description: "Regenerate industry insights whose nextUpdate has passed.",
    maxDurationMs: 5 * 60_000,
    async run({ signal }) {
      return { ...(await refreshStaleInsights({ signal })) };
    },
  },

  "digest:build": {
    name: "digest:build",
    description:
      "Fetch recent, well-read stories per industry that has a user in it, then drop stale ones.",
    /**
     * A handful of queries per industry, one HTTP call each, for every
     * industry someone here works in. Budgeted generously because the news
     * being a day late is harmless, while a half-written digest is a page with
     * holes in it.
     */
    maxDurationMs: 3 * 60_000,
    async run({ signal }) {
      const { results, pruned } = await buildDigestsForActiveIndustries({ signal });
      return {
        pruned,
        industries: results.map((result) => ({
          industry: result.industrySlug,
          fetched: result.fetched,
          stored: result.stored,
          ...(result.errors.length ? { errors: result.errors } : {}),
        })),
      };
    },
  },

  "interviews:sweep": {
    name: "interviews:sweep",
    description: "Abandon spoken interview sessions left open with no answer for an hour.",
    /**
     * One UPDATE. The task exists because a session's only end condition is a
     * user pressing "finish", and tabs get closed: without the sweep, the
     * interview page would keep offering a conversation from last week as
     * "resume where you left off", and the session list would fill with
     * sessions that never ended.
     *
     * It costs no model calls. An abandoned session is never reported on.
     */
    maxDurationMs: 30_000,
    async run() {
      return { ...(await sweepStaleSessions()) };
    },
  },
};

export const CRON_TASK_NAMES = Object.keys(CRON_TASKS) as CronTaskName[];

export function isCronTaskName(value: string): value is CronTaskName {
  // `in` also matches inherited keys, so /api/cron/toString would be accepted
  // as a task and then fail on `task.run` with a 500 instead of a clean 404.
  return Object.hasOwn(CRON_TASKS, value);
}

export type CronRunResult = {
  task: CronTaskName;
  status: "ok" | "error" | "timeout";
  startedAt: string;
  durationMs: number;
  detail?: Record<string, unknown>;
  error?: string;
};

/**
 * Runs one task with its own timeout, and never throws.
 *
 * The scheduler's HTTP status says whether the run was *authorised and
 * dispatched*, not whether the work succeeded — a failing feed must not make
 * the platform retry the whole task. The outcome is in the body, and in the
 * log line.
 */
export async function runCronTask(
  name: CronTaskName,
  options: { signal?: AbortSignal } = {},
): Promise<CronRunResult> {
  const task = CRON_TASKS[name];
  const startedAt = new Date();
  const started = performance.now();

  const timeout = new AbortController();
  const timer = setTimeout(
    () => timeout.abort(new Error("task budget exceeded")),
    task.maxDurationMs,
  );
  // Either the caller giving up or the budget expiring stops the task.
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout.signal])
    : timeout.signal;

  try {
    const detail = await task.run({ signal });
    const durationMs = Math.round(performance.now() - started);
    logger.info({ task: name, durationMs, detail }, "cron task done");
    return { task: name, status: "ok", startedAt: startedAt.toISOString(), durationMs, detail };
  } catch (error) {
    const durationMs = Math.round(performance.now() - started);
    const timedOut = timeout.signal.aborted;
    const message = error instanceof Error ? error.message : "unknown error";

    logger[timedOut ? "warn" : "error"](
      { task: name, durationMs, err: message },
      timedOut ? "cron task hit its budget" : "cron task failed",
    );

    return {
      task: name,
      status: timedOut ? "timeout" : "error",
      startedAt: startedAt.toISOString(),
      durationMs,
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}
