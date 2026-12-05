import { MockEmbeddingModelV4 } from "ai/test";
import { beforeEach, describe, expect, it } from "vitest";

import { EMBEDDING_BATCH_SIZE, EMBEDDING_DIMENSIONS } from "@/server/ai/models";
import {
  clearEmbeddingCache,
  contentHash,
  embedQuery,
  embedTexts,
  parseVectorLiteral,
  toVectorLiteral,
} from "@/server/rag/embed";

/**
 * The embedding layer.
 *
 * Nothing here touches the network: the provider is `MockEmbeddingModelV4`,
 * injected through `options.model`. What is worth testing is everything the
 * free tier forces on us — duplicate collapse, caching, batch sizing, bounded
 * concurrency — plus the two invariants the pgvector column depends on:
 * exactly 1024 dimensions, and unit length.
 */

/** A deterministic unit vector, distinct per text. */
function vectorFor(text: string, dimensions = EMBEDDING_DIMENSIONS): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  const index = Number.parseInt(contentHash(text).slice(0, 8), 16) % dimensions;
  vector[index] = 1;
  return vector;
}

function mockModel(options: { tokens?: number | null } = {}) {
  return new MockEmbeddingModelV4({
    modelId: "mock-bge-m3",
    maxEmbeddingsPerCall: EMBEDDING_BATCH_SIZE,
    doEmbed: async ({ values }) => ({
      embeddings: values.map((value) => vectorFor(value)),
      usage: options.tokens === null ? undefined : { tokens: options.tokens ?? 11 },
      warnings: [],
    }),
  });
}

beforeEach(() => {
  // The cache is module state and lives for the process, so each test starts
  // from cold.
  clearEmbeddingCache();
});

describe("embedTexts", () => {
  it("returns one vector per text, in input order", async () => {
    const model = mockModel();
    const texts = ["go backend engineer", "staff frontend role", "rust systems work"];

    const { embeddings } = await embedTexts(texts, { model });

    expect(embeddings).toHaveLength(3);
    for (const [index, text] of texts.entries()) {
      expect(embeddings[index]).toEqual(vectorFor(text));
    }
  });

  it("does no work for an empty list", async () => {
    const model = mockModel();
    const result = await embedTexts([], { model });

    expect(result).toEqual({ embeddings: [], tokensUsed: 0, cacheHits: 0, calls: 0 });
    expect(model.doEmbedCalls).toHaveLength(0);
  });

  it("embeds a duplicated text once and fans the vector back out", async () => {
    const model = mockModel();
    // Job feeds repeat boilerplate across hundreds of postings; on a
    // 10,000-neuron-a-day account that is the difference between a backfill
    // completing and not.
    const boilerplate = "About us: we are a fast-growing remote-first company.";
    const texts = [boilerplate, "Senior Go engineer, Berlin.", boilerplate, boilerplate];

    const { embeddings, cacheHits } = await embedTexts(texts, { model });

    expect(model.doEmbedCalls).toHaveLength(1);
    expect(model.doEmbedCalls[0].values).toEqual([boilerplate, "Senior Go engineer, Berlin."]);
    expect(cacheHits).toBe(2);
    expect(embeddings[0]).toEqual(embeddings[2]);
    expect(embeddings[0]).toEqual(embeddings[3]);
    expect(embeddings[1]).not.toEqual(embeddings[0]);
  });

  it("serves a repeated text from the process cache without calling the provider", async () => {
    const model = mockModel();

    const first = await embedTexts(["a chunk of resume text"], { model });
    const second = await embedTexts(["a chunk of resume text"], { model });

    expect(model.doEmbedCalls).toHaveLength(1);
    expect(second.cacheHits).toBe(1);
    expect(second.calls).toBe(0);
    expect(second.tokensUsed).toBe(0);
    expect(second.embeddings[0]).toEqual(first.embeddings[0]);
  });

  it("bypassCache forces a fresh provider call", async () => {
    const model = mockModel();

    await embedTexts(["measure me"], { model });
    await embedTexts(["measure me"], { model, bypassCache: true });

    expect(model.doEmbedCalls).toHaveLength(2);
  });

  it("keys the cache by model, so switching models does not reuse the old space", async () => {
    const first = mockModel();
    const second = new MockEmbeddingModelV4({
      modelId: "some-other-embedding-model",
      maxEmbeddingsPerCall: EMBEDDING_BATCH_SIZE,
      doEmbed: async ({ values }) => ({
        embeddings: values.map((value) => vectorFor(value)),
        usage: { tokens: 3 },
        warnings: [],
      }),
    });

    await embedTexts(["shared text"], { model: first });
    await embedTexts(["shared text"], { model: second });

    // Two models' vectors are not interchangeable even for identical input.
    expect(second.doEmbedCalls).toHaveLength(1);
  });

  it("splits a large set into batches no bigger than the provider's limit", async () => {
    const model = mockModel();
    const texts = Array.from({ length: 200 }, (_, index) => `chunk number ${index}`);

    const { embeddings, calls } = await embedTexts(texts, { model });

    expect(embeddings).toHaveLength(200);
    expect(calls).toBe(Math.ceil(200 / EMBEDDING_BATCH_SIZE));
    expect(model.doEmbedCalls).toHaveLength(calls);
    for (const call of model.doEmbedCalls) {
      // The provider's own limit; left at the library default (3,000) the REST
      // endpoint would reject the request outright.
      expect(call.values.length).toBeLessThanOrEqual(EMBEDDING_BATCH_SIZE);
    }
  });

  it("keeps at most two requests in flight", async () => {
    let inFlight = 0;
    let peak = 0;

    const model = new MockEmbeddingModelV4({
      modelId: "mock-bge-m3",
      maxEmbeddingsPerCall: EMBEDDING_BATCH_SIZE,
      doEmbed: async ({ values }) => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight--;
        return {
          embeddings: values.map((value) => vectorFor(value)),
          usage: { tokens: 1 },
          warnings: [],
        };
      },
    });

    // Six batches' worth. Unbounded, this would open six simultaneous requests
    // and burn the account's daily neuron budget in one burst.
    const texts = Array.from({ length: EMBEDDING_BATCH_SIZE * 6 }, (_, i) => `text ${i}`);
    await embedTexts(texts, { model });

    expect(peak).toBeLessThanOrEqual(2);
    expect(peak).toBeGreaterThan(1);
  });

  it("reports progress per batch", async () => {
    const model = mockModel();
    const texts = Array.from({ length: 150 }, (_, index) => `chunk ${index}`);
    const seen: { done: number; total: number }[] = [];

    await embedTexts(texts, { model, onProgress: (done, total) => seen.push({ done, total }) });

    expect(seen).toHaveLength(2);
    expect(seen.at(-1)).toEqual({ done: 150, total: 150 });
  });

  it("passes the provider's token usage through", async () => {
    const model = mockModel({ tokens: 42 });
    const texts = Array.from({ length: EMBEDDING_BATCH_SIZE + 1 }, (_, i) => `text ${i}`);

    const { tokensUsed } = await embedTexts(texts, { model });

    // Summed across both batches, not just the last one.
    expect(tokensUsed).toBe(84);
  });

  it("estimates tokens when the provider reports none", async () => {
    // Workers AI does not always return usage; recording zero would make the
    // ledger claim a backfill was free.
    const model = mockModel({ tokens: null });

    const { tokensUsed } = await embedTexts(["a reasonably long piece of resume prose"], { model });

    expect(tokensUsed).toBeGreaterThan(0);
  });

  it("rejects a blank text instead of spending a call on it", async () => {
    const model = mockModel();

    await expect(embedTexts(["fine", "   "], { model })).rejects.toThrow(/index 1 is empty/);
    expect(model.doEmbedCalls).toHaveLength(0);
  });

  it("rejects a vector of the wrong width, naming the migration", async () => {
    const model = new MockEmbeddingModelV4({
      modelId: "wrong-width",
      doEmbed: async ({ values }) => ({
        embeddings: values.map((value) => vectorFor(value, 768)),
        warnings: [],
      }),
    });

    // 768 dimensions is what bge-base returns. Postgres would reject the
    // insert from deep inside raw SQL; this catches it at the boundary.
    await expect(embedTexts(["text"], { model })).rejects.toThrow(/1024 dimensions/);
    await expect(embedTexts(["text"], { model })).rejects.toThrow(/migration/);
  });

  it("rejects a zero vector", async () => {
    const model = new MockEmbeddingModelV4({
      modelId: "degenerate",
      doEmbed: async ({ values }) => ({
        embeddings: values.map(() => new Array<number>(EMBEDDING_DIMENSIONS).fill(0)),
        warnings: [],
      }),
    });

    // Cosine distance against a zero vector is undefined; pgvector returns
    // NaN and the ranking becomes arbitrary.
    await expect(embedTexts(["text"], { model })).rejects.toThrow(/zero vector/);
  });

  it("rejects a short batch rather than misaligning every vector", async () => {
    const { EmbeddingFailedError } = await import("@/server/ai/errors");
    const model = new MockEmbeddingModelV4({
      modelId: "lossy",
      maxEmbeddingsPerCall: EMBEDDING_BATCH_SIZE,
      doEmbed: async ({ values }) => ({
        embeddings: values.slice(1).map((value) => vectorFor(value)),
        warnings: [],
      }),
    });

    // A provider dropping one value would shift every subsequent vector onto
    // the wrong chunk — the worst kind of failure, because it looks like it
    // worked. Caught as a typed error, whether by the SDK or by our own count
    // check behind it.
    await expect(embedTexts(["one", "two"], { model })).rejects.toBeInstanceOf(
      EmbeddingFailedError,
    );
  });

  it("normalises a vector the provider did not normalise", async () => {
    const model = new MockEmbeddingModelV4({
      modelId: "unnormalised",
      doEmbed: async ({ values }) => ({
        embeddings: values.map(() => {
          const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
          vector[0] = 3;
          vector[1] = 4;
          return vector;
        }),
        warnings: [],
      }),
    });

    const { embeddings } = await embedTexts(["text"], { model });
    const magnitude = Math.sqrt(embeddings[0].reduce((sum, x) => sum + x * x, 0));

    // The retrieval SQL turns cosine distance into a 0..1 score, which is only
    // sound for unit vectors.
    expect(magnitude).toBeCloseTo(1, 10);
    expect(embeddings[0][0]).toBeCloseTo(0.6, 10);
    expect(embeddings[0][1]).toBeCloseTo(0.8, 10);
  });

  it("fails with NoProviderError when Workers AI is not configured", async () => {
    // tests/setup/env.ts sets no CLOUDFLARE_* — the state of a fresh clone.
    const { NoProviderError } = await import("@/server/ai/errors");

    await expect(embedTexts(["text"])).rejects.toBeInstanceOf(NoProviderError);
  });
});

describe("embedQuery", () => {
  it("returns a single vector", async () => {
    const model = mockModel();

    const vector = await embedQuery("remote rust jobs in europe", { model });

    expect(vector).toEqual(vectorFor("remote rust jobs in europe"));
  });

  it("embeds a query exactly as it embeds a chunk", async () => {
    const model = mockModel();
    const text = "kubernetes platform engineering";

    const [asQuery, asChunk] = [
      await embedQuery(text, { model }),
      (await embedTexts([text], { model, bypassCache: true })).embeddings[0],
    ];

    // bge-m3 is symmetric: no "query:" / "passage:" prefix on either side. A
    // prefix on one side only would shift every similarity score.
    expect(asQuery).toEqual(asChunk);
  });
});

describe("pgvector literals", () => {
  it("round-trips a vector through the text format", () => {
    const vector = [0.125, -0.5, 1, 0];

    expect(toVectorLiteral(vector)).toBe("[0.125,-0.5,1,0]");
    expect(parseVectorLiteral(toVectorLiteral(vector))).toEqual(vector);
  });

  it("parses an empty vector", () => {
    expect(parseVectorLiteral("[]")).toEqual([]);
  });

  it("parses what Postgres actually returns, spaces included", () => {
    expect(parseVectorLiteral("[0.1, 0.2, 0.3]")).toEqual([0.1, 0.2, 0.3]);
  });
});

describe("contentHash", () => {
  it("is stable and collision-resistant enough to key a cache", () => {
    expect(contentHash("same")).toBe(contentHash("same"));
    expect(contentHash("same")).not.toBe(contentHash("same ")); // whitespace counts
    expect(contentHash("x")).toMatch(/^[0-9a-f]{64}$/);
  });
});
