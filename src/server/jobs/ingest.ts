import "server-only";

import type { JobSource } from "@/generated/prisma/enums";
import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import type { NormalizedJob } from "@/server/jobs/normalize";
import { JOB_SOURCES, type JobSourceAdapter } from "@/server/jobs/sources";
import { FeedError } from "@/server/jobs/sources/types";

const logger = log("jobs:ingest");

/**
 * Job ingestion.
 *
 * This is the background layer the schema has anticipated since day one and
 * never had: `IngestionRun` existed as a table with nothing writing to it.
 *
 * Four properties matter.
 *
 * **Idempotent.** A posting is keyed by `(source, sourceId)`, so a second run
 * updates rather than duplicates. Running the ingester twice in a row must
 * leave the table the same size.
 *
 * **Deduplicated across boards.** The same job appears on several feeds with
 * different ids. `fingerprint` is unique, so the first source to publish it
 * keeps it and later ones skip it — rather than the upsert failing on the
 * unique constraint and taking the rest of the page down with it.
 *
 * **Within its terms.** Each adapter carries the interval its source asks for,
 * and a run that is too soon is refused here rather than depending on how the
 * scheduler happens to be configured. Remotive blocks excessive requests, so
 * that check is what keeps API access.
 *
 * **Observable.** Every run writes an `IngestionRun` row — seen, upserted,
 * skipped, and the error if it failed — because "the jobs page is empty" needs
 * an answer better than reading the logs.
 *
 * Embedding is *not* done here. Indexing 1,200 fresh postings would spend the
 * account's whole daily neuron budget in one run, so `cron:embeddings:backfill`
 * picks them up at its own pace (task 5.2).
 */

export type SourceResult = {
  source: JobSource;
  status: "SUCCEEDED" | "FAILED" | "SKIPPED";
  seen: number;
  upserted: number;
  skipped: number;
  pruned: number;
  error?: string;
  /** Set when the run was refused for being too soon. */
  nextAllowedAt?: Date;
};

export type IngestSummary = {
  startedAt: Date;
  finishedAt: Date;
  results: SourceResult[];
  totals: { seen: number; upserted: number; skipped: number; pruned: number };
};

export type IngestOptions = {
  /** Restrict the run to these sources. Default: all four. */
  sources?: JobSource[];
  /** Ignore each source's minimum interval. For a manual first run. */
  force?: boolean;
  /** Skip the retention sweep. */
  skipPrune?: boolean;
  signal?: AbortSignal;
  /** Test seam: adapters to use instead of the real feeds. */
  adapters?: JobSourceAdapter[];
};

export async function ingestJobs(options: IngestOptions = {}): Promise<IngestSummary> {
  const startedAt = new Date();
  const adapters = (options.adapters ?? JOB_SOURCES).filter(
    (adapter) => !options.sources || options.sources.includes(adapter.source),
  );

  const results: SourceResult[] = [];
  for (const adapter of adapters) {
    options.signal?.throwIfAborted();
    results.push(await ingestSource(adapter, options));
  }

  const totals = results.reduce(
    (sum, result) => ({
      seen: sum.seen + result.seen,
      upserted: sum.upserted + result.upserted,
      skipped: sum.skipped + result.skipped,
      pruned: sum.pruned + result.pruned,
    }),
    { seen: 0, upserted: 0, skipped: 0, pruned: 0 },
  );

  const summary: IngestSummary = { startedAt, finishedAt: new Date(), results, totals };
  logger.info({ totals, sources: results.map((r) => `${r.source}:${r.status}`) }, "ingestion done");
  return summary;
}

async function ingestSource(
  adapter: JobSourceAdapter,
  options: IngestOptions,
): Promise<SourceResult> {
  if (!options.force) {
    const tooSoon = await nextAllowedRun(adapter);
    if (tooSoon) {
      logger.info(
        { source: adapter.source, nextAllowedAt: tooSoon.toISOString() },
        "skipping source: inside its minimum interval",
      );
      return {
        source: adapter.source,
        status: "SKIPPED",
        seen: 0,
        upserted: 0,
        skipped: 0,
        pruned: 0,
        nextAllowedAt: tooSoon,
      };
    }
  }

  const run = await client.ingestionRun.create({
    data: { source: adapter.source, status: "RUNNING" },
    select: { id: true },
  });

  let seen = 0;
  let upserted = 0;
  let skipped = 0;

  try {
    let cursor: string | null = null;

    for (let page = 0; page < adapter.maxPages; page++) {
      options.signal?.throwIfAborted();

      const fetched = await adapter.fetchPage({ cursor, signal: options.signal });
      seen += fetched.jobs.length + fetched.skipped;
      skipped += fetched.skipped;

      const written = await upsertBatch(fetched.jobs);
      upserted += written.upserted;
      skipped += written.skipped;

      if (!fetched.nextCursor) break;
      cursor = fetched.nextCursor;
    }

    const pruned = options.skipPrune ? 0 : await pruneSource(adapter);

    await client.ingestionRun.update({
      where: { id: run.id },
      data: {
        status: "SUCCEEDED",
        finishedAt: new Date(),
        itemsSeen: seen,
        itemsUpserted: upserted,
        itemsSkipped: skipped,
      },
    });

    return { source: adapter.source, status: "SUCCEEDED", seen, upserted, skipped, pruned };
  } catch (error) {
    const message =
      error instanceof FeedError
        ? error.message
        : error instanceof Error
          ? error.message
          : "unknown error";

    await client.ingestionRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        itemsSeen: seen,
        itemsUpserted: upserted,
        itemsSkipped: skipped,
        error: message.slice(0, 2_000),
      },
    });

    logger.error({ source: adapter.source, err: message }, "source failed");

    /**
     * One failing feed does not fail the run. Three working sources are worth
     * more than an all-or-nothing ingest, and the failure is recorded on its
     * own IngestionRun row.
     */
    return {
      source: adapter.source,
      status: "FAILED",
      seen,
      upserted,
      skipped,
      pruned: 0,
      error: message,
    };
  }
}

/**
 * Honours the source's minimum interval.
 *
 * Measured from the last run that actually *started*, including a failed one:
 * a feed that errors must not be retried in a tight loop, which is exactly
 * what a rate limiter reacts to.
 */
async function nextAllowedRun(adapter: JobSourceAdapter): Promise<Date | null> {
  const last = await client.ingestionRun.findFirst({
    where: { source: adapter.source },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });
  if (!last) return null;

  const nextAllowedAt = new Date(last.startedAt.getTime() + adapter.minIntervalMs);
  return nextAllowedAt > new Date() ? nextAllowedAt : null;
}

/**
 * Writes a page of postings.
 *
 * Deliberately one upsert per job rather than `createMany`: with two unique
 * constraints — `(source, sourceId)` and `fingerprint` — a batch insert fails
 * as a whole the moment one posting collides, and a cross-posted job is a
 * normal event, not an error. Per-row handling costs a round trip each and
 * buys the ability to skip exactly the colliding row.
 */
async function upsertBatch(jobs: NormalizedJob[]): Promise<{ upserted: number; skipped: number }> {
  let upserted = 0;
  let skipped = 0;

  // The same page can carry one posting twice (two locations, one role).
  const seenFingerprints = new Set<string>();

  for (const job of jobs) {
    if (seenFingerprints.has(job.fingerprint)) {
      skipped++;
      continue;
    }
    seenFingerprints.add(job.fingerprint);

    try {
      const existing = await client.job.findUnique({
        where: { fingerprint: job.fingerprint },
        select: { id: true, source: true, sourceId: true },
      });

      /**
       * Another board already has this posting. The first source to publish it
       * keeps it: re-pointing the row at a second source would churn the
       * attribution the terms require, and the apply link with it.
       */
      if (existing && (existing.source !== job.source || existing.sourceId !== job.sourceId)) {
        skipped++;
        continue;
      }

      await client.job.upsert({
        where: { source_sourceId: { source: job.source, sourceId: job.sourceId } },
        create: { ...job, ingestedAt: new Date() },
        update: {
          // Everything except the identity columns, so an edited posting is
          // picked up on the next run.
          url: job.url,
          applyUrl: job.applyUrl,
          title: job.title,
          company: job.company,
          companyLogo: job.companyLogo,
          location: job.location,
          isRemote: job.isRemote,
          workMode: job.workMode,
          employmentType: job.employmentType,
          salaryMin: job.salaryMin,
          salaryMax: job.salaryMax,
          salaryCurrency: job.salaryCurrency,
          tags: job.tags,
          descriptionHtml: job.descriptionHtml,
          descriptionText: job.descriptionText,
          publishedAt: job.publishedAt,
          fingerprint: job.fingerprint,
          ingestedAt: new Date(),
        },
      });
      upserted++;
    } catch (error) {
      skipped++;
      logger.warn(
        {
          source: job.source,
          sourceId: job.sourceId,
          err: error instanceof Error ? error.message : "unknown",
        },
        "failed to upsert job",
      );
    }
  }

  return { upserted, skipped };
}

/**
 * Drops postings past the source's retention window.
 *
 * Jobicy only exposes about a week, so holding its listings for a month would
 * mean showing jobs the source itself has dropped — stale listings are the
 * thing a job board is judged on.
 *
 * A posting is kept regardless of age when someone is using it: an application
 * in the tracker, a saved match, a generated cover letter. `Application.jobId`
 * is `onDelete: SetNull`, so a prune would not delete the application — but it
 * would silently empty the link to the posting it was about, which is worse
 * than keeping a stale row.
 */
async function pruneSource(adapter: JobSourceAdapter): Promise<number> {
  const cutoff = new Date(Date.now() - adapter.retentionDays * 86_400_000);

  const { count } = await client.job.deleteMany({
    where: {
      source: adapter.source,
      // Fall back to ingestedAt for a feed that sent no publication date.
      OR: [{ publishedAt: { lt: cutoff } }, { publishedAt: null, ingestedAt: { lt: cutoff } }],
      applications: { none: {} },
      matches: { none: {} },
      coverLetters: { none: {} },
      analyses: { none: {} },
      quizAttempts: { none: {} },
    },
  });

  if (count > 0) logger.info({ source: adapter.source, pruned: count }, "pruned stale postings");
  return count;
}

/**
 * Sweeps every source's retention window without fetching anything.
 *
 * Ingestion already prunes the source it just fetched, so this exists for the
 * case ingestion does not cover: a source that is failing, or inside its
 * interval, still accumulates stale rows that nothing sweeps. Running it on its
 * own schedule keeps retention a property of the data rather than a side effect
 * of a successful fetch.
 */
export async function pruneStaleJobs(
  options: { adapters?: JobSourceAdapter[] } = {},
): Promise<{ pruned: number; bySource: Partial<Record<JobSource, number>> }> {
  const bySource: Partial<Record<JobSource, number>> = {};
  let pruned = 0;

  for (const adapter of options.adapters ?? JOB_SOURCES) {
    const count = await pruneSource(adapter);
    bySource[adapter.source] = count;
    pruned += count;
  }

  return { pruned, bySource };
}

/** The last run per source, for the admin page and /api/health (task 7.2). */
export async function lastIngestionRuns() {
  const runs = await client.ingestionRun.findMany({
    orderBy: { startedAt: "desc" },
    take: 50,
  });

  const latest = new Map<JobSource, (typeof runs)[number]>();
  for (const run of runs) {
    if (!latest.has(run.source)) latest.set(run.source, run);
  }
  return [...latest.values()];
}
