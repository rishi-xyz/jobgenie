import "server-only";

import { rerank, type EmbeddingModel, type RerankingModel } from "ai";

import { Prisma } from "@/generated/prisma/client";
import type { DocumentKind } from "@/generated/prisma/enums";
import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import { resolveEmbeddingModel, resolveRerankModel } from "@/server/ai/providers";
import { embedQuery, toVectorLiteral } from "@/server/rag/embed";

const logger = log("rag:retrieve");

/**
 * Hybrid retrieval: pgvector ANN + Postgres full-text search, fused.
 *
 * Vector search alone is the wrong tool for job matching. Embeddings blur
 * exact tokens — "Rust" and "Go" sit near each other in a space built from
 * sentences about programming, and a query for "k8s" retrieves passages about
 * "container orchestration" while missing the posting that says `k8s` three
 * times. FTS has the opposite failure: it cannot match "ML engineer" to
 * "machine learning scientist" at all.
 *
 * So both legs run, each over the same filtered candidate set, and their
 * *ranks* are fused with Reciprocal Rank Fusion. Fusing ranks rather than
 * scores is the point: cosine similarity (0..1, clustered near 0.8) and
 * `ts_rank_cd` (unbounded, typically 0.0x) are not comparable quantities, and
 * any attempt to normalise them into one weighted score smuggles in an
 * arbitrary assumption about their distributions. Ranks have no units.
 *
 * Filters are pushed into SQL rather than applied afterwards. Post-filtering
 * an ANN result is the classic way to get an empty page: ask for 20 nearest
 * chunks, keep the remote ones, and discover that none of the 20 were remote.
 */

export type RetrievalFilters = {
  /** Restrict to these corpora. Default: all. */
  kinds?: DocumentKind[];
  /**
   * Include this user's private documents (their resumes) alongside the
   * shared corpora. Omitted, only shared documents are searched — never
   * another user's.
   */
  userId?: string | null;
  /** Restrict to specific source rows, e.g. one job and one resume. */
  refIds?: string[];
  /** JOB documents only: ignore postings older than this. */
  publishedAfter?: Date;
  /** JOB documents only: remote postings. */
  remoteOnly?: boolean;
  /** INDUSTRY_INSIGHT and INDUSTRY_UPDATE documents only. */
  industrySlug?: string;
};

export type RetrievalOptions = {
  filters?: RetrievalFilters;
  /** Chunks returned after fusion. */
  limit?: number;
  /** Candidates drawn from each leg before fusion. */
  candidates?: number;
  /** Score the shortlist with the cross-encoder. Costs a second model call. */
  rerank?: boolean;
  /**
   * Which legs to run. Both by default; a single leg is for measuring what
   * each contributes (tests/rag) and for diagnosing a bad result, not for
   * ordinary use — the whole point of the design is that neither leg is
   * sufficient alone.
   */
  legs?: ("vector" | "text")[];
  signal?: AbortSignal;
  /** Test seams. */
  embeddingModel?: EmbeddingModel;
  rerankModel?: RerankingModel;
};

export type RetrievedChunk = {
  chunkId: string;
  documentId: string;
  kind: DocumentKind;
  /** Primary key of the source row, for citation links (task 4.4). */
  refId: string;
  title: string;
  position: number;
  text: string;
  tokenCount: number;
  meta: Record<string, unknown> | null;
  /** Fused score; or the reranker's, when reranking ran. */
  score: number;
  /** 1-based rank in each leg, when that leg found it. */
  vectorRank: number | null;
  textRank: number | null;
  /** Cosine similarity, 0..1. Null when only FTS matched. */
  similarity: number | null;
  /** `ts_rank_cd`. Null when only the vector leg matched. */
  textScore: number | null;
  /** Which legs found this chunk. Both is a strong signal. */
  legs: ("vector" | "text")[];
};

const DEFAULT_LIMIT = 8;

/**
 * RRF's smoothing constant. 60 is the value from the original paper and the
 * one every implementation uses; it flattens the difference between ranks 1
 * and 2 enough that one leg cannot dominate on a single confident hit.
 */
const RRF_K = 60;

/**
 * HNSW search breadth, set per query because `hnsw.ef_search` is a session
 * GUC and cannot live in the index definition. Higher means better recall and
 * more work; 100 against `ef_construction = 128` is a reasonable middle.
 */
const HNSW_EF_SEARCH = 100;

/**
 * Up to this many distinct terms, a query is a search-box query and every term
 * must match. Beyond it, any term may, and `ts_rank_cd` sorts by how many do.
 * See the text leg below.
 */
const ALL_TERMS_MAX = 8;

/** Rows the cross-encoder scores. Each one is a model call's worth of text. */
const RERANK_CANDIDATES = 20;

type LegRow = {
  chunkId: string;
  documentId: string;
  kind: DocumentKind;
  refId: string;
  title: string;
  position: number;
  text: string;
  tokenCount: number;
  meta: Record<string, unknown> | null;
  score: number;
};

export async function retrieve(
  query: string,
  options: RetrievalOptions = {},
): Promise<RetrievedChunk[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const limit = options.limit ?? DEFAULT_LIMIT;
  // Each leg must over-fetch: fusion only improves on a single leg if there is
  // something to disagree about.
  const candidates = options.candidates ?? Math.max(20, limit * 4);

  const legs = options.legs ?? ["vector", "text"];
  const useVector = legs.includes("vector");
  const useText = legs.includes("text");
  if (!useVector && !useText) return [];

  const vector = useVector ? await queryVector(trimmed, useText, options) : null;

  const where = buildFilters(options.filters ?? {});

  /**
   * Both legs in one transaction, because `SET LOCAL` is scoped to it. Without
   * the transaction the GUC would either leak into other queries on the pooled
   * connection or be lost entirely.
   */
  const [vectorRows, textRows] = await client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('hnsw.ef_search', ${String(HNSW_EF_SEARCH)}, true)`;

    const vectorLeg = !vector
      ? []
      : await tx.$queryRaw<LegRow[]>`
      SELECT c.id              AS "chunkId",
             c."documentId"    AS "documentId",
             d.kind            AS kind,
             d."refId"         AS "refId",
             d.title           AS title,
             c.position        AS position,
             c.text            AS text,
             c."tokenCount"    AS "tokenCount",
             d.meta            AS meta,
             1 - (c.embedding <=> ${toVectorLiteral(vector)}::vector) AS score
        FROM chunk c
        JOIN document d ON d.id = c."documentId"
       WHERE c.embedding IS NOT NULL
         AND ${where}
       ORDER BY c.embedding <=> ${toVectorLiteral(vector)}::vector
       LIMIT ${candidates}
    `;

    /**
     * Two query shapes, chosen by length.
     *
     * Short (a search box): `websearch_to_tsquery`, where every term must
     * match. It understands quoted phrases and `-exclusions` the way a user
     * expects, and never throws on syntax the way `to_tsquery` does.
     *
     * Long (grounding, which searches with a whole job description): any term
     * may match. Requiring all of them is right for "rust tokio" and useless for
     * 300 words, which no chunk contains every one of, so the text leg used to
     * return nothing for exactly the queries that grounding sends. The terms
     * are the query's own stemmed, stopword-free lexemes, quoted into a
     * tsquery literal so that no lexeme is read as operator syntax (the two
     * characters a quoted lexeme cannot hold are dropped with the lexeme).
     * Ranking is unchanged: `ts_rank_cd` puts the chunks that match the most
     * terms, closest together, first.
     */
    const textLeg = !useText
      ? []
      : await tx.$queryRaw<LegRow[]>`
      SELECT c.id              AS "chunkId",
             c."documentId"    AS "documentId",
             d.kind            AS kind,
             d."refId"         AS "refId",
             d.title           AS title,
             c.position        AS position,
             c.text            AS text,
             c."tokenCount"    AS "tokenCount",
             d.meta            AS meta,
             ts_rank_cd(c."searchVector", q.query) AS score
        FROM (
          SELECT CASE
                   WHEN cardinality(tsvector_to_array(to_tsvector('english', ${trimmed}))) <= ${ALL_TERMS_MAX}
                   THEN websearch_to_tsquery('english', ${trimmed})
                   ELSE (
                     SELECT coalesce(string_agg(quote_literal(lexeme), ' | '), '')::tsquery
                       FROM unnest(tsvector_to_array(to_tsvector('english', ${trimmed}))) AS lexeme
                      WHERE strpos(lexeme, chr(39)) = 0
                        AND strpos(lexeme, chr(92)) = 0
                   )
                 END
        ) AS q(query)
        JOIN chunk c ON c."searchVector" @@ q.query
        JOIN document d ON d.id = c."documentId"
       WHERE ${where}
       ORDER BY score DESC
       LIMIT ${candidates}
    `;

    return [vectorLeg, textLeg] as const;
  });

  const fused = fuse(vectorRows, textRows, limit);

  logger.debug(
    {
      query: trimmed.slice(0, 80),
      vector: vectorRows.length,
      text: textRows.length,
      returned: fused.length,
    },
    "hybrid retrieval",
  );

  if (!options.rerank || fused.length < 2) return fused;
  return applyRerank(trimmed, fused, limit, options);
}

/**
 * The query's embedding, or null to run on full text alone.
 *
 * Hybrid by default, but not hybrid-or-nothing. With no embedding provider
 * configured, or one that fails for this query, the text leg still has
 * something to say, and returning it beats the empty grounding the caller
 * would otherwise get. Only a caller that asked for the vector leg alone (the
 * quality harness, a diagnosis) gets the error, since text cannot stand in.
 */
async function queryVector(
  query: string,
  textLegAvailable: boolean,
  options: RetrievalOptions,
): Promise<number[] | null> {
  if (!textLegAvailable) {
    return embedQuery(query, { model: options.embeddingModel, signal: options.signal });
  }

  // Not configured: the expected state of a fresh clone, so no warning.
  if (!(options.embeddingModel ?? resolveEmbeddingModel())) return null;

  try {
    return await embedQuery(query, { model: options.embeddingModel, signal: options.signal });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    logger.warn(
      { err: error instanceof Error ? error.message : "unknown" },
      "query embedding failed, retrieving on full text alone",
    );
    return null;
  }
}

/**
 * Reciprocal Rank Fusion.
 *
 * Exported because it is the one piece of retrieval that can be tested without
 * a database, and the place an off-by-one would quietly reorder every result.
 */
export function reciprocalRankFusion<T>(
  legs: { name: "vector" | "text"; rows: T[] }[],
  keyOf: (row: T) => string,
): Map<string, { score: number; ranks: Partial<Record<"vector" | "text", number>> }> {
  const fused = new Map<
    string,
    { score: number; ranks: Partial<Record<"vector" | "text", number>> }
  >();

  for (const leg of legs) {
    for (const [index, row] of leg.rows.entries()) {
      const rank = index + 1;
      const key = keyOf(row);
      const entry = fused.get(key) ?? { score: 0, ranks: {} };
      entry.score += 1 / (RRF_K + rank);
      entry.ranks[leg.name] = rank;
      fused.set(key, entry);
    }
  }

  return fused;
}

function fuse(vectorRows: LegRow[], textRows: LegRow[], limit: number): RetrievedChunk[] {
  const fused = reciprocalRankFusion(
    [
      { name: "vector", rows: vectorRows },
      { name: "text", rows: textRows },
    ],
    (row) => row.chunkId,
  );

  const byId = new Map<string, LegRow>();
  for (const row of [...vectorRows, ...textRows]) {
    if (!byId.has(row.chunkId)) byId.set(row.chunkId, row);
  }

  const similarity = new Map(vectorRows.map((row) => [row.chunkId, Number(row.score)]));
  const textScore = new Map(textRows.map((row) => [row.chunkId, Number(row.score)]));

  return [...fused.entries()]
    .map(([chunkId, { score, ranks }]) => {
      const row = byId.get(chunkId)!;
      const legs: ("vector" | "text")[] = [];
      if (ranks.vector) legs.push("vector");
      if (ranks.text) legs.push("text");

      return {
        chunkId,
        documentId: row.documentId,
        kind: row.kind,
        refId: row.refId,
        title: row.title,
        position: Number(row.position),
        text: row.text,
        tokenCount: Number(row.tokenCount),
        meta: row.meta,
        score,
        vectorRank: ranks.vector ?? null,
        textRank: ranks.text ?? null,
        similarity: similarity.get(chunkId) ?? null,
        textScore: textScore.get(chunkId) ?? null,
        legs,
      } satisfies RetrievedChunk;
    })
    .sort((a, b) => b.score - a.score || a.chunkId.localeCompare(b.chunkId))
    .slice(0, limit);
}

/**
 * Re-scores the shortlist with a cross-encoder, which reads query and passage
 * together instead of comparing two vectors built in isolation. It is strictly
 * better at relevance and strictly more expensive, hence opt-in.
 *
 * A reranker failure returns the fused order rather than an error: the results
 * were already good enough to show, and losing the page to a second model's
 * outage would be a worse trade than losing the reordering.
 */
async function applyRerank(
  query: string,
  chunks: RetrievedChunk[],
  limit: number,
  options: RetrievalOptions,
): Promise<RetrievedChunk[]> {
  const model = options.rerankModel ?? resolveRerankModel();
  if (!model) {
    logger.debug("rerank requested but Workers AI is not configured; returning fused order");
    return chunks;
  }

  const shortlist = chunks.slice(0, RERANK_CANDIDATES);

  try {
    const result = await rerank({
      model,
      query,
      documents: shortlist.map((chunk) => chunk.text),
      topN: limit,
      abortSignal: options.signal,
    });

    return result.ranking.map(({ originalIndex, score }) => ({
      ...shortlist[originalIndex],
      score,
    }));
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : "unknown" },
      "rerank failed, falling back to fused order",
    );
    return chunks.slice(0, limit);
  }
}

/**
 * Builds the WHERE fragment shared by both legs.
 *
 * Kind-specific filters are written as `kind <> X OR predicate`, which reads
 * as "this filter constrains X documents and leaves the others alone" — so a
 * query for remote jobs can still surface the user's resume and the industry
 * outlook alongside them.
 */
function buildFilters(filters: RetrievalFilters): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];

  /**
   * The security boundary. A document with a `userId` is private to that user;
   * without a userId in the filters, only shared documents are visible. This
   * is a WHERE clause rather than a post-filter precisely because a mistake
   * here leaks one person's resume into another person's results.
   */
  conditions.push(
    filters.userId
      ? Prisma.sql`(d."userId" IS NULL OR d."userId" = ${filters.userId})`
      : Prisma.sql`d."userId" IS NULL`,
  );

  if (filters.kinds && filters.kinds.length > 0) {
    conditions.push(Prisma.sql`d.kind = ANY(${filters.kinds}::"DocumentKind"[])`);
  }

  if (filters.refIds && filters.refIds.length > 0) {
    conditions.push(Prisma.sql`d."refId" = ANY(${filters.refIds}::text[])`);
  }

  if (filters.remoteOnly) {
    conditions.push(
      Prisma.sql`(d.kind <> 'JOB' OR EXISTS (
        SELECT 1 FROM job j WHERE j.id = d."refId" AND j."isRemote"
      ))`,
    );
  }

  if (filters.publishedAfter) {
    // Against job.publishedAt, which is indexed, rather than a JSON extraction
    // from document.meta, which could not use an index.
    conditions.push(
      Prisma.sql`(d.kind <> 'JOB' OR EXISTS (
        SELECT 1 FROM job j
         WHERE j.id = d."refId"
           AND j."publishedAt" IS NOT NULL
           AND j."publishedAt" >= ${filters.publishedAfter}
      ))`,
    );
  }

  if (filters.industrySlug) {
    conditions.push(
      Prisma.sql`(
        d.kind NOT IN ('INDUSTRY_INSIGHT', 'INDUSTRY_UPDATE')
        OR EXISTS (
          SELECT 1 FROM industry_insight i
           WHERE i.id = d."refId" AND i.slug = ${filters.industrySlug}
        )
        OR EXISTS (
          SELECT 1 FROM industry_update u
           WHERE u.id = d."refId" AND u."industrySlug" = ${filters.industrySlug}
        )
      )`,
    );
  }

  return Prisma.join(conditions, " AND ");
}
