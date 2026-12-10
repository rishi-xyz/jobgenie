import "server-only";

import { log } from "@/lib/logger";
import { client } from "@/lib/prisma";
import { fetchHackerNewsUpdates, type NormalizedUpdate } from "@/server/learning/sources/hackernews";
import { queriesForIndustry } from "@/server/learning/topics";

const logger = log("learning:digest");

/**
 * The industry digest.
 *
 * One row per industry and URL (the table's unique key), built from searches
 * that are themselves per industry. Runs on a schedule rather than per
 * request: every user in an industry reads the same news, so fetching it once
 * a day for everyone is both cheaper and faster than fetching it when a page
 * opens.
 */

export type DigestResult = {
  industrySlug: string;
  fetched: number;
  stored: number;
  queries: number;
  errors: string[];
};

/** Updates older than this are no longer "what changed". */
const RETENTION_DAYS = 45;
const PER_QUERY = 8;

export async function buildDigest(
  industrySlug: string,
  options: { signal?: AbortSignal } = {},
): Promise<DigestResult> {
  const queries = queriesForIndustry(industrySlug);
  const errors: string[] = [];

  // Merged across queries before storing, so one story matching two terms is
  // one row and the count reported is the count written.
  const byUrl = new Map<string, NormalizedUpdate>();

  for (const query of queries) {
    try {
      const { updates } = await fetchHackerNewsUpdates({
        query,
        perPage: PER_QUERY,
        signal: options.signal,
      });

      for (const update of updates) {
        const existing = byUrl.get(update.url);
        if (!existing || existing.signal < update.signal) byUrl.set(update.url, update);
      }
    } catch (error) {
      logger.warn({ industrySlug, query, err: error }, "digest query failed");
      errors.push(error instanceof Error ? error.message : "fetch failed");
    }
  }

  let stored = 0;

  for (const update of byUrl.values()) {
    const existing = await client.industryUpdate.findUnique({
      where: { industrySlug_url: { industrySlug, url: update.url } },
      select: { id: true },
    });

    if (existing) {
      // A story's points change as it is discussed, so its summary can too.
      await client.industryUpdate.update({
        where: { id: existing.id },
        data: { title: update.title, summary: update.summary, kind: update.kind },
      });
      continue;
    }

    await client.industryUpdate.create({
      data: {
        industrySlug,
        url: update.url,
        kind: update.kind,
        title: update.title,
        summary: update.summary,
        source: update.source,
        publishedAt: update.publishedAt,
      },
    });
    stored++;
  }

  logger.info(
    { industrySlug, queries: queries.length, found: byUrl.size, stored },
    "digest built",
  );

  return {
    industrySlug,
    fetched: byUrl.size,
    stored,
    queries: queries.length,
    errors,
  };
}

/**
 * Builds the digest for every industry that has a user in it.
 *
 * Not every industry in the list: fetching news for industries nobody here
 * works in spends HTTP calls on pages nobody will open.
 */
export async function buildDigestsForActiveIndustries(options: { signal?: AbortSignal } = {}) {
  const rows = await client.profile.findMany({
    where: { industry: { not: null } },
    distinct: ["industry"],
    select: { industry: true },
  });

  const results: DigestResult[] = [];

  for (const row of rows) {
    if (!row.industry) continue;
    results.push(await buildDigest(row.industry, options));
  }

  const pruned = await pruneDigest();
  logger.info({ industries: results.length, pruned }, "digest run finished");

  return { results, pruned };
}

/** Drops updates nobody would call news any more. */
export async function pruneDigest(retentionDays = RETENTION_DAYS): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000);
  const { count } = await client.industryUpdate.deleteMany({
    where: { publishedAt: { lt: cutoff } },
  });
  return count;
}

/** The digest for one industry, newest first. */
export async function recentUpdates(industrySlug: string | null, take = 12) {
  if (!industrySlug) return [];

  return client.industryUpdate.findMany({
    where: { industrySlug },
    orderBy: { publishedAt: "desc" },
    take,
    select: {
      id: true,
      kind: true,
      title: true,
      summary: true,
      url: true,
      source: true,
      publishedAt: true,
    },
  });
}
