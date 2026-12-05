import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { env } from "@/env";
import { client } from "@/lib/prisma";
import { clearEmbeddingCache } from "@/server/rag/embed";
import { indexDocument } from "@/server/rag/indexer";
import { retrieve } from "@/server/rag/retrieve";
import { fakeEmbeddingModel } from "../helpers/embeddings";
import { fixtureDocuments, labelledQueries, type LabelledQuery } from "./fixtures";

/**
 * The retrieval-quality harness (task 4.4).
 *
 * Retrieval changes — a different chunk size, a different fusion constant, one
 * leg dropped to save a query — are otherwise argued about by anecdote. This
 * turns them into numbers over a labelled fixture set: recall@5, MRR, and what
 * each leg contributes on its own.
 *
 * **What the numbers mean depends on the embedder.** With no Workers AI
 * credentials the embeddings are a hashed bag-of-words stand-in, so the harness
 * measures retrieval *mechanics*: the SQL, the filters, the fusion, the
 * chunking. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN and the same
 * harness measures the real model's semantics instead — which is the point of
 * keeping the fixtures small enough to re-embed on demand.
 *
 * The assertions are therefore about properties that must hold either way:
 * the fused ranking is never worse than its best leg, and nothing regresses
 * below a floor. The printed report is for when you want the actual figures.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

const USER = "fx-user";
const usingRealProvider = Boolean(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN);
const model = usingRealProvider ? undefined : fakeEmbeddingModel();

const K = 5;

type Metrics = { recall: number; mrr: number; precision: number };

async function measure(
  legs?: ("vector" | "text")[],
): Promise<Metrics & { perQuery: Map<string, number> }> {
  let recall = 0;
  let mrr = 0;
  let precision = 0;
  const perQuery = new Map<string, number>();

  for (const labelled of labelledQueries) {
    const results = await retrieve(labelled.query, {
      embeddingModel: model,
      filters: { userId: USER },
      limit: K,
      legs,
    });

    // Several chunks can come from one document; a document is retrieved if
    // any of its chunks is.
    const retrieved: string[] = [];
    for (const result of results) {
      if (!retrieved.includes(result.refId)) retrieved.push(result.refId);
    }

    const hits = labelled.relevant.filter((refId) => retrieved.includes(refId));
    const queryRecall = hits.length / labelled.relevant.length;

    const firstRelevant = retrieved.findIndex((refId) => labelled.relevant.includes(refId));
    const queryMrr = firstRelevant === -1 ? 0 : 1 / (firstRelevant + 1);

    recall += queryRecall;
    mrr += queryMrr;
    precision += retrieved.length === 0 ? 0 : hits.length / retrieved.length;
    perQuery.set(labelled.query, queryRecall);
  }

  const n = labelledQueries.length;
  return { recall: recall / n, mrr: mrr / n, precision: precision / n, perQuery };
}

function format(value: number): string {
  return value.toFixed(3);
}

beforeAll(async () => {
  await client.document.deleteMany({
    where: { refId: { in: fixtureDocuments.map((document) => document.refId) } },
  });
  await client.user.upsert({
    where: { id: USER },
    create: { id: USER, name: "Fixture", email: "fx@jobgenie.local", updatedAt: new Date() },
    update: {},
  });

  clearEmbeddingCache();
  for (const document of fixtureDocuments) {
    await indexDocument(document, { model });
  }
}, 120_000);

afterAll(async () => {
  await client.document.deleteMany({
    where: { refId: { in: fixtureDocuments.map((document) => document.refId) } },
  });
  await client.usageLedger.deleteMany({ where: { userId: USER } });
  await client.dailyUsage.deleteMany({ where: { userId: USER } });
  await client.user.deleteMany({ where: { id: USER } });
});

describe("retrieval quality", () => {
  it("reports recall, MRR and precision per leg and fused", async () => {
    const [hybrid, vectorOnly, textOnly] = [
      await measure(),
      await measure(["vector"]),
      await measure(["text"]),
    ];

    const rows = [
      ["leg", `recall@${K}`, "MRR", `precision@${K}`],
      ["hybrid", format(hybrid.recall), format(hybrid.mrr), format(hybrid.precision)],
      ["vector", format(vectorOnly.recall), format(vectorOnly.mrr), format(vectorOnly.precision)],
      ["text", format(textOnly.recall), format(textOnly.mrr), format(textOnly.precision)],
    ];

    process.stdout.write(
      `\nretrieval quality (${usingRealProvider ? "Workers AI bge-m3" : "hashed bag-of-words stand-in"}, ${labelledQueries.length} queries)\n` +
        rows.map((row) => row.map((cell) => cell.padEnd(14)).join("")).join("\n") +
        "\n\n",
    );

    /**
     * The property that justifies running two queries instead of one: fusing
     * them must not rank worse than the better leg alone. A change that broke
     * RRF — a sign flip, a rank counted from zero — would show up here rather
     * than as vaguely worse results months later.
     */
    expect(hybrid.recall).toBeGreaterThanOrEqual(
      Math.max(vectorOnly.recall, textOnly.recall) - 0.001,
    );
    expect(hybrid.mrr).toBeGreaterThanOrEqual(Math.max(vectorOnly.mrr, textOnly.mrr) - 0.05);

    // Floors, so a regression fails rather than being noticed later.
    expect(hybrid.recall).toBeGreaterThan(0.6);
    expect(hybrid.mrr).toBeGreaterThan(0.7);
  }, 120_000);

  it("finds the single right answer for an unambiguous query", async () => {
    const unambiguous: LabelledQuery[] = labelledQueries.filter(
      (labelled) => labelled.relevant.length === 1,
    );

    for (const labelled of unambiguous) {
      const results = await retrieve(labelled.query, {
        embeddingModel: model,
        filters: { userId: USER },
        limit: 3,
      });

      expect(
        results.some((result) => result.refId === labelled.relevant[0]),
        `"${labelled.query}" (${labelled.note}) should retrieve ${labelled.relevant[0]}`,
      ).toBe(true);
    }
  }, 120_000);

  it("keeps a rare exact token findable, which is why the text leg exists", async () => {
    // "k8s" appears in exactly one document. An embedding-only index can lose
    // it among "container orchestration" passages; FTS cannot.
    const results = await retrieve("k8s", {
      embeddingModel: model,
      filters: { userId: USER },
      limit: 3,
      legs: ["text"],
    });

    expect(results[0]?.refId).toBe("fx-job-platform");
  });
});
