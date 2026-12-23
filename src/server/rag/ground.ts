import "server-only";

import type { DocumentKind } from "@/generated/prisma/enums";
import { log } from "@/lib/logger";
import { retrieve, type RetrievalOptions, type RetrievedChunk } from "@/server/rag/retrieve";

const logger = log("rag:ground");

/**
 * Turns retrieval into prompt context and citations.
 *
 * This is the step that makes the difference the whole phase is for. Asked
 * about a specific job with only its title to go on, a model invents
 * everything concrete. Here it reads the posting's own passages, and what the
 * field is currently reporting.
 *
 * Three things have to be got right here, and all three are about restraint:
 *
 *  - **A token budget.** Context is not free: it is charged against the daily
 *    allowance on every call, and a model given 6,000 tokens of excerpts
 *    writes a worse answer than one given the best 1,500.
 *  - **Diversity.** Five chunks from one section say one thing five times. A cap per document forces the budget to spread.
 *  - **Honest attribution.** Every excerpt is labelled, and the label is what
 *    the UI renders as a source chip. A marker the model invents links
 *    nowhere, so it is removed rather than rendered as a dead chip.
 */

export type Citation = {
  /** The label used in the prompt, e.g. `S1`. */
  marker: string;
  chunkId: string;
  kind: DocumentKind;
  refId: string;
  title: string;
  /** Where the chip points. Null when nothing can be linked yet. */
  href: string | null;
  /** Short excerpt, for the chip's tooltip. */
  snippet: string;
  score: number;
};

export type Grounding = {
  /** Labelled passages, in rank order, ready for a prompt section. */
  excerpts: string[];
  citations: Citation[];
  /** The chunks behind them, so groundings can be merged and re-labelled. */
  chunks: RetrievedChunk[];
  /** Tokens of context this will add to the prompt. */
  tokens: number;
};

export type GroundOptions = RetrievalOptions & {
  /** Tokens of excerpt text to spend. */
  tokenBudget?: number;
  /** Chunks from any one document, so the budget spreads across sources. */
  maxPerDocument?: number;
};

const DEFAULT_TOKEN_BUDGET = 1_500;
const DEFAULT_MAX_PER_DOCUMENT = 3;
const SNIPPET_CHARS = 240;

export const EMPTY_GROUNDING: Grounding = {
  excerpts: [],
  citations: [],
  chunks: [],
  tokens: 0,
};

/**
 * Picks the chunks that fit the budget.
 *
 * Rank order, with two rules: no more than `maxPerDocument` from one document,
 * and a chunk that does not fit is skipped rather than ending the selection —
 * one 400-token passage should not cost three 50-token ones their place.
 */
export function budgetChunks(
  chunks: RetrievedChunk[],
  options: { tokenBudget?: number; maxPerDocument?: number } = {},
): RetrievedChunk[] {
  const budget = options.tokenBudget ?? DEFAULT_TOKEN_BUDGET;
  const maxPerDocument = options.maxPerDocument ?? DEFAULT_MAX_PER_DOCUMENT;

  const chosen: RetrievedChunk[] = [];
  const perDocument = new Map<string, number>();
  let spent = 0;

  for (const chunk of chunks) {
    const used = perDocument.get(chunk.documentId) ?? 0;
    if (used >= maxPerDocument) continue;
    if (spent + chunk.tokenCount > budget) continue;

    chosen.push(chunk);
    perDocument.set(chunk.documentId, used + 1);
    spent += chunk.tokenCount;
  }

  return chosen;
}

/** Where a source chip points. */
export function citationHref(
  chunk: Pick<RetrievedChunk, "kind" | "refId" | "meta">,
): string | null {
  const url = typeof chunk.meta?.url === "string" ? chunk.meta.url : null;

  switch (chunk.kind) {
    case "JOB":
      // The posting itself, not its page in the app, so the link still works
      // in text that has been copied out of here.
      return url;
    case "INDUSTRY_INSIGHT":
      return "/dashboard";
    case "INDUSTRY_UPDATE":
    case "LEARNING_ITEM":
      return url;
  }
}

export function toCitations(chunks: RetrievedChunk[]): Citation[] {
  return chunks.map((chunk, index) => ({
    marker: `S${index + 1}`,
    chunkId: chunk.chunkId,
    kind: chunk.kind,
    refId: chunk.refId,
    title: chunk.title,
    href: citationHref(chunk),
    snippet: snippet(chunk.text),
    score: chunk.score,
  }));
}

function snippet(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= SNIPPET_CHARS ? flat : `${flat.slice(0, SNIPPET_CHARS).trimEnd()}…`;
}

/** `[S1] Title\n\n<text>` — the form the prompt sections expect. */
export function formatExcerpts(chunks: RetrievedChunk[], citations: Citation[]): string[] {
  return chunks.map((chunk, index) => `[${citations[index].marker}] ${chunk.title}\n${chunk.text}`);
}

/** Retrieve, budget, label. The general entry point. */
export async function ground(query: string, options: GroundOptions = {}): Promise<Grounding> {
  try {
    const chunks = await retrieve(query, options);
    if (chunks.length === 0) return EMPTY_GROUNDING;

    const chosen = budgetChunks(chunks, options);
    const citations = toCitations(chosen);

    return {
      excerpts: formatExcerpts(chosen, citations),
      citations,
      chunks: chosen,
      tokens: chosen.reduce((total, chunk) => total + chunk.tokenCount, 0),
    };
  } catch (error) {
    /**
     * Grounding is an enhancement, not a precondition. With no embedding
     * provider configured — the state of a fresh clone — retrieval cannot run,
     * and refusing to ask any question at all would be a worse answer than
     * asking an ungrounded one.
     */
    logger.warn(
      { err: error instanceof Error ? error.message : "unknown" },
      "grounding unavailable, continuing without context",
    );
    return EMPTY_GROUNDING;
  }
}

/** Longest query text worth embedding; the rest adds noise, not signal. */
const MAX_QUERY_CHARS = 2_000;

/**
 * Combines groundings from several retrievals into one, re-labelled S1..Sn.
 *
 * Needed because a kind-specific restriction cannot be expressed as one query:
 * `refIds` applies to every row, so asking for "this job's chunks and the
 * industry's news" in a single call would filter the news out by its own id.
 * Two narrow queries are the honest shape, and the second embedding of the
 * same text is a cache hit, not a second provider call.
 */
export function mergeGroundings(...groundings: Grounding[]): Grounding {
  const chunks: RetrievedChunk[] = [];
  const seen = new Set<string>();

  for (const grounding of groundings) {
    for (const chunk of grounding.chunks) {
      if (seen.has(chunk.chunkId)) continue;
      seen.add(chunk.chunkId);
      chunks.push(chunk);
    }
  }

  if (chunks.length === 0) return EMPTY_GROUNDING;

  const citations = toCitations(chunks);
  return {
    excerpts: formatExcerpts(chunks, citations),
    citations,
    chunks,
    tokens: chunks.reduce((total, chunk) => total + chunk.tokenCount, 0),
  };
}

/**
 * Context for an interview question set: the posting being prepared for, and
 * the industry outlook that says what the field is currently asking about.
 */
export async function groundInterview(input: {
  userId: string;
  industry: string | null;
  skills: string[];
  jobId?: string | null;
  industrySlug?: string | null;
  options?: GroundOptions;
}): Promise<Grounding> {
  const query = [input.industry, ...input.skills]
    .filter(Boolean)
    .join(", ")
    .slice(0, MAX_QUERY_CHARS);
  if (!query) return EMPTY_GROUNDING;

  const industry = await ground(query, {
    ...input.options,
    filters: {
      kinds: ["INDUSTRY_INSIGHT", "INDUSTRY_UPDATE"],
      ...(input.industrySlug ? { industrySlug: input.industrySlug } : {}),
      ...input.options?.filters,
    },
    limit: 4,
    tokenBudget: 700,
  });

  if (!input.jobId) return industry;

  const job = await ground(query, {
    ...input.options,
    filters: { kinds: ["JOB"], refIds: [input.jobId] },
    limit: 3,
    tokenBudget: 600,
  });

  // The job leads: questions for a specific posting should come from it.
  return mergeGroundings(job, industry);
}
