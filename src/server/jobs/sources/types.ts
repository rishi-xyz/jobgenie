import type { JobSource } from "@/generated/prisma/enums";
import type { NormalizedJob } from "@/server/jobs/normalize";

/**
 * What every feed adapter provides.
 *
 * The four sources differ in more than their JSON. They differ in what they
 * *require of us*, and those requirements are data on the adapter rather than
 * prose in a README, so the ingester and the UI can both honour them:
 *
 *  - how often we may call (Remotive: "max 4 times a day", and excessive
 *    requests are blocked)
 *  - whether a followed backlink is mandatory (RemoteOK: "please link back
 *    with follow, and without nofollow… If you do not we'll have to suspend
 *    API access")
 *  - where the apply button must point (Jobicy: "all application buttons
 *    redirect to the original job URL provided in this feed")
 *
 * `parse` takes whatever the endpoint returned and yields normalised jobs. It
 * must never throw for one bad item: a run of 1,200 postings cannot be lost to
 * a single malformed one, so items that fail validation are returned as
 * `skipped` instead.
 */
export type FetchedPage = {
  jobs: NormalizedJob[];
  /** Items the feed sent that could not be normalised. */
  skipped: number;
  /** Opaque token for the next page, when the feed has one. */
  nextCursor: string | null;
};

export type Attribution = {
  /** Display name, as the source asks to be credited. */
  name: string;
  /** Where the credit link points. */
  url: string;
  /** True when the terms require a followed link, not `rel="nofollow"`. */
  requiresFollowedLink: boolean;
  /** True when apply buttons must go to the feed's own URL for the posting. */
  applyMustUseSourceUrl: boolean;
  /** The sentence to render beside a job card. */
  notice: string;
};

export type JobSourceAdapter = {
  source: JobSource;
  attribution: Attribution;
  /**
   * Smallest gap between two runs of this source, from its terms. The
   * ingester refuses to run sooner, so the terms are enforced in code rather
   * than depending on how the scheduler happens to be configured.
   */
  minIntervalMs: number;
  /** Pages per run. Each page is one HTTP call. */
  maxPages: number;
  /**
   * How long a posting from this source may stay in our database. Jobicy's
   * feed only exposes the last seven days, so keeping its jobs for a month
   * would mean serving listings the source itself no longer shows.
   */
  retentionDays: number;
  fetchPage(input: { cursor: string | null; signal?: AbortSignal }): Promise<FetchedPage>;
};

/** Shared fetch: a timeout, a self-identifying agent, and typed failure. */
export class FeedError extends Error {
  constructor(
    readonly source: JobSource,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(`${source}: ${message}`, options);
    this.name = "FeedError";
  }
}

const FETCH_TIMEOUT_MS = 30_000;

export async function fetchJson(
  source: JobSource,
  url: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  let response: Response;
  try {
    response = await fetch(url, {
      signal: combined,
      headers: {
        accept: "application/json",
        /**
         * These feeds ask to know who is calling, and a generic agent is the
         * first thing a rate limiter blocks. It identifies the application,
         * never the user — nothing about whose account triggered the run
         * leaves this process.
         */
        "user-agent": "JobGenie/0.1 (job aggregator; +https://github.com/jobgenie)",
      },
      // Ingestion is a scheduled job; a cached response would quietly make a
      // run a no-op.
      cache: "no-store",
    });
  } catch (error) {
    if (timeout.aborted) throw new FeedError(source, `no response within ${FETCH_TIMEOUT_MS}ms`);
    throw new FeedError(source, error instanceof Error ? error.message : "fetch failed", {
      cause: error,
    });
  }

  if (!response.ok) {
    throw new FeedError(source, `HTTP ${response.status} ${response.statusText}`);
  }

  try {
    return await response.json();
  } catch (error) {
    throw new FeedError(source, "response was not JSON", { cause: error });
  }
}
