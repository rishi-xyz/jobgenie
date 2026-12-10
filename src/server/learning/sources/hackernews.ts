import "server-only";

import { z } from "zod";

import type { IndustryUpdateKind } from "@/generated/prisma/enums";
import { fetchJson } from "@/server/jobs/sources/types";

/**
 * "What changed in your field", from Hacker News.
 *
 * Same constraint as the catalogue: `IndustryUpdate.url` has to point at
 * something real. The Algolia search API behind HN is free, needs no key, and
 * returns the story's own link, points and date — so an update is a thing that
 * was published and that people read, not a model's recollection of the year.
 *
 * Two parameters do the work. `search_by_date` plus a `created_at_i` floor
 * keeps it to the recent past: the relevance-ranked endpoint happily returns a
 * 2018 story for "fintech", which is not news. A `points` floor keeps out the
 * long tail of self-promotion — at ten points a story has been seen by enough
 * people to be worth a user's attention.
 */

const SOURCE = "hacker-news";

const hitSchema = z.object({
  objectID: z.string(),
  title: z.string().nullish(),
  url: z.string().url().nullish(),
  author: z.string().nullish(),
  points: z.number().int().nullish(),
  num_comments: z.number().int().nullish(),
  created_at: z.string(),
  story_text: z.string().nullish(),
});

const envelopeSchema = z.object({
  hits: z.array(z.unknown()),
  nbHits: z.number().int().nullish(),
});

export type NormalizedUpdate = {
  title: string;
  url: string;
  source: string;
  kind: IndustryUpdateKind;
  summary: string;
  publishedAt: Date;
  /** Points, for ranking before storage. */
  signal: number;
};

/**
 * What kind of change this is, decided from the story itself.
 *
 * Classified in code rather than by a model: the five kinds are mostly
 * recognisable from the domain and a handful of words, a model call per story
 * would cost a few hundred tokens each to produce the same label, and the
 * rules can be read and argued with. Order matters — a court ruling about a
 * framework release is still a regulation story.
 */
const CLASSIFIERS: { kind: IndustryUpdateKind; test: (text: string, host: string) => boolean }[] = [
  {
    kind: "REGULATION",
    test: (text) =>
      /\b(regulat\w+|compliance|gdpr|hipaa|sec |ftc|antitrust|lawsuit|court|ruling|ban(?:s|ned)?|legislation|law|act\b|sanction\w*|privacy shield|dma|dsa)\b/i.test(
        text,
      ),
  },
  {
    kind: "RESEARCH",
    test: (text, host) =>
      host.includes("arxiv.org") ||
      host.includes("nature.com") ||
      host.includes("acm.org") ||
      /\b(paper|study|researchers?|we prove|benchmark results)\b/i.test(text),
  },
  {
    kind: "MARKET",
    test: (text) =>
      /\b(acquir\w+|acquisition|funding|raises?|raised|series [a-e]\b|ipo|layoffs?|valuation|shut(?:ting)? down|hiring freeze|revenue|market share)\b/i.test(
        text,
      ),
  },
  {
    kind: "TOOL_RELEASE",
    test: (text) =>
      /\b(releas\w+|launch\w*|announc\w+|now available|v?\d+\.\d+(?:\.\d+)?\b|deprecat\w+|end of life|eol)\b/i.test(
        text,
      ) ||
      /\bshow hn\b/i.test(text) ||
      /**
       * "Stable", "beta" and "GA" only count next to a release word. On their
       * own they classified "Chinese Fusion Reactor Just Kept Plasma Stable
       * for 3 Hours" as a tool release.
       */
      /\b(stable|beta|ga)\b[^.]{0,30}\b(release|version|channel|build)\b/i.test(text) ||
      /\b(release|version|channel|build)\b[^.]{0,30}\b(stable|beta|ga)\b/i.test(text),
  },
];

export function classifyUpdate(title: string, url: string): IndustryUpdateKind {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }

  for (const classifier of CLASSIFIERS) {
    if (classifier.test(title, host)) return classifier.kind;
  }

  // The default is the broadest of the five: something in the field moved.
  return "FRAMEWORK";
}

/** HN's own item page, which is the canonical link for a text post. */
function itemUrl(objectID: string): string {
  return `https://news.ycombinator.com/item?id=${objectID}`;
}

export function normaliseHackerNewsHit(input: unknown): NormalizedUpdate | null {
  const parsed = hitSchema.safeParse(input);
  if (!parsed.success) return null;

  const hit = parsed.data;
  const title = hit.title?.trim();
  if (!title) return null;

  const published = new Date(hit.created_at);
  if (Number.isNaN(published.getTime())) return null;

  // An Ask HN or a Launch HN has no outbound link; its own thread is the page.
  const url = hit.url ?? itemUrl(hit.objectID);

  const points = hit.points ?? 0;
  const comments = hit.num_comments ?? 0;

  /**
   * The summary is either the post's own text or a factual line about the
   * discussion. Never a generated précis of a page nobody fetched: a summary
   * of an article we have not read is a guess presented as a fact.
   */
  const ownText = hit.story_text
    ? hit.story_text
        .replace(/<[^>]+>/g, " ")
        .replace(/&(?:amp|lt|gt|quot|#x27|#39);/g, (entity) =>
          entity === "&amp;"
            ? "&"
            : entity === "&lt;"
              ? "<"
              : entity === "&gt;"
                ? ">"
                : entity === "&quot;"
                  ? '"'
                  : "'",
        )
        .replace(/\s+/g, " ")
        .trim()
    : "";

  const summary = ownText
    ? ownText.slice(0, 500)
    : `${points} point${points === 1 ? "" : "s"} and ${comments} comment${
        comments === 1 ? "" : "s"
      } on Hacker News.`;

  return {
    title,
    url,
    source: "Hacker News",
    kind: classifyUpdate(title, url),
    summary,
    publishedAt: published,
    signal: points,
  };
}

export async function fetchHackerNewsUpdates(input: {
  query: string;
  sinceDays?: number;
  minPoints?: number;
  perPage?: number;
  signal?: AbortSignal;
}): Promise<{ updates: NormalizedUpdate[]; skipped: number }> {
  const since = Math.floor(Date.now() / 1_000) - (input.sinceDays ?? 30) * 86_400;
  const minPoints = input.minPoints ?? 10;

  const url =
    `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(input.query)}` +
    `&tags=story&hitsPerPage=${input.perPage ?? 10}` +
    `&numericFilters=${encodeURIComponent(`created_at_i>${since},points>${minPoints}`)}` +
    /**
     * Without these two, the digest is about anything. Algolia searches the
     * story's text as well as its title, and applies typo tolerance: a search
     * for "rust" returned a Chinese fusion reactor, warnings from Nvidia and
     * an article about oil wells in Los Angeles, none of which mention Rust in
     * their titles. Restricted to the title and URL with typos off, the same
     * query returns formal verification for Rust, a Shopify renderer rewrite
     * and "Why not rewrite ESLint in Rust?".
     */
    `&restrictSearchableAttributes=${encodeURIComponent("title,url")}&typoTolerance=false`;

  const payload = await fetchJson(SOURCE, url, input.signal);
  const envelope = envelopeSchema.safeParse(payload);
  if (!envelope.success) return { updates: [], skipped: 0 };

  const updates: NormalizedUpdate[] = [];
  let skipped = 0;

  for (const hit of envelope.data.hits) {
    const update = normaliseHackerNewsHit(hit);
    if (update) updates.push(update);
    else skipped++;
  }

  return { updates, skipped };
}
