import "server-only";

import { createHash } from "node:crypto";

import { embedMany, type EmbeddingModel } from "ai";

import { log } from "@/lib/logger";
import { EmbeddingFailedError, NoProviderError } from "@/server/ai/errors";
import {
  EMBEDDING_BATCH_SIZE,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MAX_PARALLEL,
  EMBEDDING_TIMEOUT_MS,
  WORKERS_AI_EMBEDDING_MODEL,
} from "@/server/ai/models";
import { resolveEmbeddingModel } from "@/server/ai/providers";
import { tokenLength } from "@/server/rag/chunk";

const logger = log("rag:embed");

/**
 * Embeddings for the RAG index.
 *
 * Everything here exists to spend as few Workers AI neurons as possible, since
 * the free allowance is 10,000 per day **for the whole account** — not per
 * user. Three layers of thrift, cheapest first:
 *
 *  1. **Duplicate collapse.** Identical texts inside one call are embedded
 *     once and the vector is fanned back out. Job feeds repeat boilerplate
 *     ("About us", benefits lists) across hundreds of postings, so this is not
 *     a hypothetical saving.
 *  2. **Process cache.** A content hash of each text maps to its vector for
 *     the life of the process, so a re-index of a mostly-unchanged corpus in
 *     one run pays only for what moved.
 *  3. **Document hash.** The durable layer, one level up: `Document.contentHash`
 *     lets the indexer (task 4.2) skip an unchanged document without ever
 *     reaching this module.
 *
 * The cache is deliberately in-process rather than in Postgres. A vector cache
 * table would be a second copy of `chunk.embedding` with its own invalidation
 * problem; the row that already holds the vector *is* the cache, and the
 * indexer consults it.
 */

/** A dense vector. Plain `number[]`, which is what pgvector's text input wants. */
export type EmbeddingVector = number[];

export type EmbedResult = {
  /** One vector per input text, in input order. */
  embeddings: EmbeddingVector[];
  /** Tokens the provider charged, or an estimate when it reports none. */
  tokensUsed: number;
  /** Texts served without a provider call (duplicates and cache hits). */
  cacheHits: number;
  /** Provider round-trips made. Useful for neuron-budget accounting. */
  calls: number;
};

export type EmbedOptions = {
  /** Override the model. Tests pass `MockEmbeddingModelV4`; nothing else should. */
  model?: EmbeddingModel;
  /** Caller's cancellation, combined with the per-batch timeout. */
  signal?: AbortSignal;
  /** Progress for long backfills: called after each batch. */
  onProgress?: (done: number, total: number) => void;
  /** Skip the process cache — used when measuring real provider behaviour. */
  bypassCache?: boolean;
};

/** sha256 of the text, hex. The identity of a piece of content. */
export function contentHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Bounded FIFO cache, keyed by `modelId:contentHash`.
 *
 * The model id is in the key because two models' vectors are not
 * interchangeable, and a dev switching models must not get the old space back.
 */
const CACHE_LIMIT = 4_096;
const cache = new Map<string, EmbeddingVector>();

function cacheGet(key: string): EmbeddingVector | undefined {
  return cache.get(key);
}

function cacheSet(key: string, vector: EmbeddingVector): void {
  if (cache.size >= CACHE_LIMIT) {
    // Map iterates in insertion order, so the first key is the oldest.
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(key, vector);
}

/** Test seam; also useful from a dev console after changing models. */
export function clearEmbeddingCache(): void {
  cache.clear();
}

/**
 * Embeds many texts, in order.
 *
 * Batching is done here rather than left to `embedMany`'s own splitting so
 * that a long backfill reports progress and fails per batch instead of losing
 * thousands of vectors to one bad request. Within a batch, `embedMany` handles
 * retries.
 */
export async function embedTexts(
  texts: string[],
  options: EmbedOptions = {},
): Promise<EmbedResult> {
  if (texts.length === 0) return { embeddings: [], tokensUsed: 0, cacheHits: 0, calls: 0 };

  const blank = texts.findIndex((text) => !text.trim());
  if (blank >= 0) {
    // A blank string costs a neuron and yields a vector that is near every
    // query. The chunker never emits one, so this is a caller bug.
    throw new EmbeddingFailedError(`text at index ${blank} is empty`);
  }

  const model = options.model ?? resolveEmbeddingModel();
  if (!model) {
    throw new NoProviderError(
      "Embeddings require Cloudflare Workers AI; set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN",
    );
  }

  const modelId = typeof model === "string" ? model : model.modelId;
  const results = new Array<EmbeddingVector | undefined>(texts.length);

  /**
   * Unique texts, each remembering every position it occupies. This is both
   * the duplicate collapse and the cache lookup in one pass.
   */
  const pending = new Map<string, { text: string; positions: number[] }>();
  let cacheHits = 0;

  for (const [index, text] of texts.entries()) {
    const key = `${modelId}:${contentHash(text)}`;

    if (!options.bypassCache) {
      const hit = cacheGet(key);
      if (hit) {
        results[index] = hit;
        cacheHits++;
        continue;
      }
    }

    const existing = pending.get(key);
    if (existing) {
      existing.positions.push(index);
      cacheHits++;
      continue;
    }
    pending.set(key, { text, positions: [index] });
  }

  const batches = chunkIntoBatches([...pending.entries()], EMBEDDING_BATCH_SIZE);
  let tokensUsed = 0;
  let done = 0;

  await mapWithConcurrency(batches, EMBEDDING_MAX_PARALLEL, async (batch) => {
    const values = batch.map(([, entry]) => entry.text);
    const { embeddings, tokens } = await embedBatch(model, values, options.signal);

    for (const [i, [key, entry]] of batch.entries()) {
      const vector = embeddings[i];
      if (!options.bypassCache) cacheSet(key, vector);
      for (const position of entry.positions) results[position] = vector;
    }

    tokensUsed += tokens;
    done += batch.length;
    options.onProgress?.(done, pending.size);
  });

  const missing = results.findIndex((vector) => vector === undefined);
  if (missing >= 0) {
    // Cannot happen with the loop above; asserted rather than returning a
    // sparse array that would become a NULL embedding in Postgres.
    throw new EmbeddingFailedError(`no vector produced for text at index ${missing}`);
  }

  logger.debug(
    { texts: texts.length, unique: pending.size, cacheHits, calls: batches.length, tokensUsed },
    "embedded texts",
  );

  return {
    embeddings: results as EmbeddingVector[],
    tokensUsed,
    cacheHits,
    calls: batches.length,
  };
}

/** Embeds one text — a search query, or a single document. */
export async function embedQuery(
  text: string,
  options: EmbedOptions = {},
): Promise<EmbeddingVector> {
  /**
   * bge-m3 needs no asymmetric "query:" / "passage:" prefix: it is trained for
   * both roles in one space, unlike the e5 family. Queries and chunks are
   * therefore embedded identically — which matters, because a prefix on one
   * side only would quietly shift every similarity score.
   */
  const { embeddings } = await embedTexts([text], options);
  return embeddings[0];
}

/** One provider round-trip, with a timeout and dimension validation. */
async function embedBatch(
  model: EmbeddingModel,
  values: string[],
  callerSignal?: AbortSignal,
): Promise<{ embeddings: EmbeddingVector[]; tokens: number }> {
  const timeout = AbortSignal.timeout(EMBEDDING_TIMEOUT_MS);
  const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;

  let result;
  try {
    result = await embedMany({
      model,
      values,
      abortSignal: signal,
      // The batches are already sized to the model's limit, so there is
      // nothing for the SDK to split or parallelise inside one call.
      maxParallelCalls: 1,
    });
  } catch (error) {
    if (timeout.aborted) {
      throw new EmbeddingFailedError(`provider did not respond within ${EMBEDDING_TIMEOUT_MS}ms`, {
        cause: error,
      });
    }
    if (callerSignal?.aborted) throw error;
    throw new EmbeddingFailedError(error instanceof Error ? error.message : String(error), {
      cause: error,
    });
  }

  if (result.embeddings.length !== values.length) {
    throw new EmbeddingFailedError(
      `provider returned ${result.embeddings.length} vectors for ${values.length} texts`,
    );
  }

  const embeddings = result.embeddings.map((vector, index) => {
    if (vector.length !== EMBEDDING_DIMENSIONS) {
      throw new EmbeddingFailedError(
        `expected ${EMBEDDING_DIMENSIONS} dimensions from ${WORKERS_AI_EMBEDDING_MODEL}, got ${vector.length} at index ${index}; the chunk.embedding column is vector(${EMBEDDING_DIMENSIONS}) and a model change needs a migration`,
      );
    }
    return normalise(vector as EmbeddingVector);
  });

  /**
   * Workers AI does not always report embedding token usage, and the SDK sums
   * a missing count across calls into `NaN` rather than omitting it. Falling
   * back to the tokenizer keeps the ledger roughly honest instead of recording
   * zero — or NaN — for every backfill.
   */
  const reported = result.usage?.tokens;
  const tokens = Number.isFinite(reported)
    ? (reported as number)
    : values.reduce((total, value) => total + tokenLength(value), 0);

  return { embeddings, tokens };
}

/**
 * L2-normalises a vector.
 *
 * bge-m3 already returns unit vectors, so this is usually a no-op costing one
 * pass. It is here because the HNSW index uses `vector_cosine_ops` and the
 * retrieval SQL converts distance to a 0..1 score — arithmetic that is only
 * sound for unit-length vectors, and that would be subtly wrong if a future
 * provider returned unnormalised ones.
 */
function normalise(vector: EmbeddingVector): EmbeddingVector {
  let sumOfSquares = 0;
  for (const component of vector) sumOfSquares += component * component;

  if (sumOfSquares === 0) {
    throw new EmbeddingFailedError("provider returned a zero vector");
  }

  const magnitude = Math.sqrt(sumOfSquares);
  // Already unit length within floating-point noise: leave it untouched.
  if (Math.abs(magnitude - 1) < 1e-6) return vector;
  return vector.map((component) => component / magnitude);
}

/**
 * pgvector's text input format: `[0.1,0.2,...]`.
 *
 * Prisma Client cannot read or write `Unsupported("vector(1024)")`, so every
 * embedding crosses into Postgres through raw SQL as this literal, cast with
 * `::vector`. Parameterised — never interpolated — at the call site.
 */
export function toVectorLiteral(vector: EmbeddingVector): string {
  return `[${vector.join(",")}]`;
}

/** The inverse, for reading a vector back out of raw SQL. */
export function parseVectorLiteral(literal: string): EmbeddingVector {
  const inner = literal.trim().replace(/^\[/, "").replace(/\]$/, "");
  if (!inner) return [];
  return inner.split(",").map((part) => Number.parseFloat(part));
}

function chunkIntoBatches<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
}

/**
 * Runs `worker` over `items` with at most `limit` in flight.
 *
 * `p-limit` would do this, but it is nine lines against a dependency, and
 * `Promise.all` over all batches at once is the thing to avoid: a backfill of
 * 5,000 chunks would open 52 simultaneous requests and exhaust the account's
 * daily neuron budget in one burst.
 */
async function mapWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      await worker(items[index]);
    }
  });

  await Promise.all(runners);
}
