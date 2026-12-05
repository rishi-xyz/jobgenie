import "server-only";

import { log } from "@/lib/logger";
import { client } from "@/lib/prisma";
import { QuotaExceededError } from "@/server/ai/errors";
import { indexIndustryInsight } from "@/server/rag/indexer";
import { generateIndustryInsights, saveIndustryInsights } from "@/server/insights/generate";

const logger = log("insights:refresh");

/**
 * Refreshes industry insights whose week has elapsed.
 *
 * The question this has to answer is **whose quota pays**. Generation is a
 * metered model call and a scheduled run has no signed-in user, so the options
 * are a system account that bypasses metering, or a real user.
 *
 * It charges a real user: the insight is generated for the people whose profile
 * points at that slug, and one of them is about to read it. The attached users
 * are tried in turn and the first whose quota allows the call wins — so a
 * single user who is out of tokens does not stall a slug that ten others share,
 * and nobody is charged twice for the same row. A slug nobody is attached to is
 * not refreshed at all; there is no one to generate it for, and it would be the
 * one call in the system that nothing accounts for.
 *
 * Insights that are still fresh are left alone, so the task is cheap to run
 * often and safe to retry.
 */
export async function refreshStaleInsights(
  options: { limit?: number; signal?: AbortSignal; now?: Date } = {},
): Promise<{
  refreshed: number;
  skipped: number;
  failed: number;
  slugs: { slug: string; status: "refreshed" | "skipped" | "failed"; reason?: string }[];
}> {
  const limit = options.limit ?? 20;
  const now = options.now ?? new Date();

  const stale = await client.industryInsight.findMany({
    where: { nextUpdate: { lte: now } },
    orderBy: { nextUpdate: "asc" },
    take: limit,
    select: { slug: true },
  });

  const slugs: { slug: string; status: "refreshed" | "skipped" | "failed"; reason?: string }[] = [];
  let refreshed = 0;
  let skipped = 0;
  let failed = 0;

  for (const { slug } of stale) {
    options.signal?.throwIfAborted();

    const profiles = await client.profile.findMany({
      where: { industrySlug: slug },
      // The most recently updated profile first: the likeliest to be read next.
      orderBy: { updatedAt: "desc" },
      select: { userId: true },
      take: 10,
    });

    if (profiles.length === 0) {
      skipped++;
      slugs.push({ slug, status: "skipped", reason: "no profile attached" });
      continue;
    }

    let done = false;
    let lastError: string | undefined;

    for (const { userId } of profiles) {
      try {
        const insights = await generateIndustryInsights(userId, slug);
        const saved = await saveIndustryInsights(slug, insights);

        // Keep retrieval in step: the insight is one of the five corpora, and
        // a refreshed row whose chunks still hold last week's numbers would
        // ground answers in data the dashboard no longer shows.
        try {
          await indexIndustryInsight(saved.slug);
        } catch (error) {
          logger.warn(
            { slug, err: error instanceof Error ? error.message : "unknown" },
            "insight refreshed but not re-indexed",
          );
        }

        refreshed++;
        slugs.push({ slug, status: "refreshed" });
        done = true;
        break;
      } catch (error) {
        lastError = error instanceof Error ? error.message : "unknown error";

        // Out of tokens is not a failure of the task: try whoever else shares
        // the slug.
        if (error instanceof QuotaExceededError) continue;

        // Anything else — no provider configured, a safety block, the model
        // down — will fail for the next user too.
        break;
      }
    }

    if (!done) {
      failed++;
      slugs.push({ slug, status: "failed", reason: lastError });
      logger.warn({ slug, err: lastError }, "insight refresh failed for every attached user");
    }
  }

  return { refreshed, skipped, failed, slugs };
}
