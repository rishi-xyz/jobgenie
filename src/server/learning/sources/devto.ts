import "server-only";

import { z } from "zod";

import { fetchJson } from "@/server/jobs/sources/types";

/**
 * dev.to as a learning catalogue.
 *
 * The problem this solves: a `LearningItem` has a `url` and an
 * `estimatedMinutes`, and both have to be true. A model asked for "resources
 * to learn Terraform" will produce plausible URLs that 404 and times it made
 * up, which is worse than no catalogue at all — it is a product that sends
 * users to dead pages.
 *
 * dev.to's public API needs no key, returns real URLs, and gives
 * `reading_time_minutes` computed from the article itself. So every item in
 * the catalogue is a page that existed when it was ingested, with a time
 * estimate its own publisher computed.
 */

const SOURCE = "dev.to";

const articleSchema = z.object({
  id: z.number(),
  title: z.string().min(1),
  description: z.string().nullish(),
  url: z.string().url(),
  published_at: z.string().nullish(),
  reading_time_minutes: z.number().int().positive().nullish(),
  positive_reactions_count: z.number().int().nullish(),
  comments_count: z.number().int().nullish(),
  tag_list: z.union([z.array(z.string()), z.string()]).nullish(),
  user: z.object({ name: z.string().nullish(), username: z.string().nullish() }).nullish(),
});

export type DevToArticle = z.infer<typeof articleSchema>;

export type CatalogueCandidate = {
  title: string;
  url: string;
  provider: string;
  type: "ARTICLE";
  skills: string[];
  estimatedMinutes: number | null;
  summary: string | null;
  publishedAt: Date | null;
  /** Reactions, used only to rank candidates; not stored. */
  signal: number;
};

/** The API returns `tag_list` as an array on some endpoints and a CSV on others. */
function tags(value: DevToArticle["tag_list"]): string[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return value.split(",").map((tag) => tag.trim());
  return [];
}

export function normaliseDevToArticle(
  input: unknown,
  skill: string,
): CatalogueCandidate | null {
  const parsed = articleSchema.safeParse(input);
  if (!parsed.success) return null;

  const article = parsed.data;
  const published = article.published_at ? new Date(article.published_at) : null;

  return {
    title: article.title.trim(),
    url: article.url,
    provider: SOURCE,
    type: "ARTICLE",
    /**
     * The skill that was searched for comes first, so a plan item can say
     * which gap it is for; the article's own tags follow, which lets one
     * article serve two gaps.
     */
    skills: [skill, ...tags(article.tag_list).filter((tag) => tag !== skill)].slice(0, 6),
    estimatedMinutes: article.reading_time_minutes ?? null,
    summary: article.description?.trim() || null,
    publishedAt: published && !Number.isNaN(published.getTime()) ? published : null,
    signal: article.positive_reactions_count ?? 0,
  };
}

/**
 * Articles for one skill, best first.
 *
 * `top=365` asks dev.to for the year's most-reacted articles on the tag rather
 * than the newest: a tutorial written last week with no readers is a worse
 * place to send someone than one a thousand people found useful.
 */
export async function fetchDevToArticles(input: {
  skill: string;
  tag: string;
  perPage?: number;
  signal?: AbortSignal;
}): Promise<{ candidates: CatalogueCandidate[]; skipped: number }> {
  const url = `https://dev.to/api/articles?tag=${encodeURIComponent(input.tag)}&per_page=${
    input.perPage ?? 10
  }&top=365`;

  const payload = await fetchJson(SOURCE, url, input.signal);
  if (!Array.isArray(payload)) {
    return { candidates: [], skipped: 0 };
  }

  const candidates: CatalogueCandidate[] = [];
  let skipped = 0;

  for (const item of payload) {
    const candidate = normaliseDevToArticle(item, input.skill);
    if (candidate) candidates.push(candidate);
    else skipped++;
  }

  return { candidates, skipped };
}
