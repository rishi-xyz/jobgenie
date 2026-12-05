import { createHash } from "node:crypto";

import { MockEmbeddingModelV4 } from "ai/test";

import { EMBEDDING_BATCH_SIZE, EMBEDDING_DIMENSIONS } from "@/server/ai/models";

/**
 * A deterministic stand-in for bge-m3.
 *
 * Hashed bag-of-words: each token lands in one dimension, so two texts sharing
 * vocabulary are genuinely close under cosine similarity. That is enough
 * structure to test *ranking* — which is what retrieval is — without a network
 * call or a 2GB model, and it fails the same way a real embedding would if the
 * SQL compared the wrong vectors.
 */
export function fakeVector(text: string, dimensions = EMBEDDING_DIMENSIONS): number[] {
  const vector = new Array<number>(dimensions).fill(0);

  const tokens = text.toLowerCase().match(/[a-z0-9+#.]+/g) ?? [];
  for (const token of tokens) {
    const index = Number.parseInt(createHash("sha256").update(token).digest("hex").slice(0, 8), 16);
    vector[index % dimensions] += 1;
  }

  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  // A text with no tokens at all would be a zero vector, which the embedder
  // rejects; give it one fixed direction instead.
  if (magnitude === 0) {
    vector[0] = 1;
    return vector;
  }

  return vector.map((value) => value / magnitude);
}

export function fakeEmbeddingModel(): MockEmbeddingModelV4 {
  return new MockEmbeddingModelV4({
    modelId: "fake-bge-m3",
    maxEmbeddingsPerCall: EMBEDDING_BATCH_SIZE,
    doEmbed: async ({ values }) => ({
      embeddings: values.map((value) => fakeVector(value)),
      usage: { tokens: values.reduce((total, value) => total + value.length, 0) },
      warnings: [],
    }),
  });
}
