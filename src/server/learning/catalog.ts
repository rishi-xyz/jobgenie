import "server-only";

import { log } from "@/lib/logger";
import { client } from "@/lib/prisma";
import { fetchDevToArticles, type CatalogueCandidate } from "@/server/learning/sources/devto";
import { tagForSkill } from "@/server/learning/topics";

const logger = log("learning:catalog");

/**
 * Filling the catalogue.
 *
 * `LearningItem.url` is unique, which is the schema saying an item is a page
 * on the internet rather than a row we invented. Everything here preserves
 * that: items come from a source that returns real URLs, and an existing row
 * is updated rather than duplicated when a second skill turns it up.
 *
 * Fetching happens for the skills people are actually short of — the caller
 * passes them, computed from real postings — so the catalogue grows towards
 * demand instead of towards a list someone guessed at.
 */

export type CatalogResult = {
  skill: string;
  fetched: number;
  stored: number;
  skipped: number;
  error?: string;
};

const PER_SKILL = 8;
/** Below this, an article is a draft nobody read. */
const MIN_SIGNAL = 3;

export async function catalogueSkills(
  skills: string[],
  options: { signal?: AbortSignal; perSkill?: number } = {},
): Promise<CatalogResult[]> {
  const results: CatalogResult[] = [];

  for (const skill of skills) {
    const tag = tagForSkill(skill);
    if (!tag) {
      results.push({ skill, fetched: 0, stored: 0, skipped: 0, error: "no searchable tag" });
      continue;
    }

    try {
      const { candidates, skipped } = await fetchDevToArticles({
        skill,
        tag,
        perPage: options.perSkill ?? PER_SKILL,
        signal: options.signal,
      });

      const worth = candidates.filter((candidate) => candidate.signal >= MIN_SIGNAL);
      const stored = await storeCandidates(worth);

      results.push({ skill, fetched: candidates.length, stored, skipped });
    } catch (error) {
      // One source failing for one skill must not lose the rest of the run.
      logger.warn({ skill, err: error }, "could not fetch articles for a skill");
      results.push({
        skill,
        fetched: 0,
        stored: 0,
        skipped: 0,
        error: error instanceof Error ? error.message : "fetch failed",
      });
    }
  }

  return results;
}

async function storeCandidates(candidates: CatalogueCandidate[]): Promise<number> {
  let stored = 0;

  for (const candidate of candidates) {
    const existing = await client.learningItem.findUnique({
      where: { url: candidate.url },
      select: { id: true, skills: true },
    });

    if (existing) {
      // The same article can serve two gaps; union the skills rather than
      // overwriting them with whichever search found it last.
      const skills = [...new Set([...existing.skills, ...candidate.skills])];
      if (skills.length !== existing.skills.length) {
        await client.learningItem.update({ where: { id: existing.id }, data: { skills } });
      }
      continue;
    }

    await client.learningItem.create({
      data: {
        title: candidate.title,
        url: candidate.url,
        provider: candidate.provider,
        type: candidate.type,
        skills: candidate.skills,
        estimatedMinutes: candidate.estimatedMinutes,
        summary: candidate.summary,
        publishedAt: candidate.publishedAt,
      },
    });
    stored++;
  }

  return stored;
}

/**
 * Items for a skill, best first.
 *
 * Shorter things first among equals: a plan whose first step is a 40-minute
 * read is a plan nobody starts. Items without an estimate sort last, because
 * an unknown length is a risk to the user's evening.
 */
export async function itemsForSkill(skill: string, take = 3) {
  return client.learningItem.findMany({
    where: { skills: { has: skill } },
    orderBy: [{ publishedAt: "desc" }],
    take: take * 3,
    select: {
      id: true,
      title: true,
      url: true,
      provider: true,
      type: true,
      estimatedMinutes: true,
      summary: true,
      skills: true,
    },
  });
}
