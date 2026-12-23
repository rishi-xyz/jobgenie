import { MockEmbeddingModelV4 } from "ai/test";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { client } from "@/lib/prisma";
import { NoProviderError } from "@/server/ai/errors";
import { resolveEmbeddingModel } from "@/server/ai/providers";
import { clearEmbeddingCache } from "@/server/rag/embed";
import {
  backfill,
  indexDocument,
  indexJob,
  removeDocument,
  repairMissingEmbeddings,
} from "@/server/rag/indexer";
import { retrieve } from "@/server/rag/retrieve";
import { fakeEmbeddingModel } from "../helpers/embeddings";

/**
 * The indexer and hybrid retrieval, against real Postgres with pgvector.
 *
 * This is the half of phase 4 that mocks cannot cover. Everything that can go
 * wrong here is SQL: a `vector(1024)` written as a string, an ANN query whose
 * operator does not match the index's opclass, a filter applied after the
 * `LIMIT` instead of inside it, or a user-scope predicate that leaks one
 * person's documents into another person's results. The embedding model is faked
 * (hashed bag-of-words, deterministic) so the vectors are meaningful without
 * a network call; the database is not faked at all.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

const USER_A = "rag-user-a";
const USER_B = "rag-user-b";
const JOB_RUST = "rag-job-rust";
const JOB_DJANGO = "rag-job-django";
const NOTE_A = "rag-note-a";
const NOTE_B = "rag-note-b";
const LEARNING = "rag-learning-1";
const INSIGHT = "rag-insight-1";
const UPDATE = "rag-update-1";
const TEXT_ONLY = "rag-text-only";

/**
 * Two private documents. Nothing in the app writes one since resumes stopped
 * being stored, but the index still supports them, and the rule that keeps one
 * person's out of another's results is not one to leave untested.
 */
const PRIVATE_A = {
  kind: "LEARNING_ITEM" as const,
  refId: NOTE_A,
  userId: USER_A,
  title: "Alice's notes",
  text: "## Experience\n\nBuilt a Rust ingestion service on Tokio handling 40k messages per second.\n\n## Skills\n\nRust, Postgres, Kubernetes.",
};
const PRIVATE_B = {
  kind: "LEARNING_ITEM" as const,
  refId: NOTE_B,
  userId: USER_B,
  title: "Bob's notes",
  text: "## Experience\n\nHead pastry chef. Laminated dough, viennoiserie, Rust-coloured caramel.",
};

const model = fakeEmbeddingModel();

async function wipe() {
  await client.document.deleteMany({
    where: {
      refId: {
        in: [JOB_RUST, JOB_DJANGO, NOTE_A, NOTE_B, LEARNING, INSIGHT, UPDATE, TEXT_ONLY],
      },
    },
  });
  await client.job.deleteMany({ where: { id: { in: [JOB_RUST, JOB_DJANGO] } } });
  await client.learningItem.deleteMany({ where: { id: LEARNING } });
  await client.industryUpdate.deleteMany({ where: { id: UPDATE } });
  await client.industryInsight.deleteMany({ where: { id: INSIGHT } });
  await client.usageLedger.deleteMany({ where: { userId: { in: [USER_A, USER_B] } } });
  await client.dailyUsage.deleteMany({ where: { userId: { in: [USER_A, USER_B] } } });
  await client.user.deleteMany({ where: { id: { in: [USER_A, USER_B] } } });
}

beforeAll(async () => {
  await wipe();

  await client.user.createMany({
    data: [
      { id: USER_A, name: "A", email: "rag-a@jobgenie.local", updatedAt: new Date() },
      { id: USER_B, name: "B", email: "rag-b@jobgenie.local", updatedAt: new Date() },
    ],
  });

  await client.job.createMany({
    data: [
      {
        id: JOB_RUST,
        source: "ARBEITNOW",
        sourceId: "rag-1",
        url: "https://example.com/rust",
        title: "Senior Rust Engineer",
        company: "Acme",
        location: "Berlin",
        isRemote: true,
        workMode: "REMOTE",
        tags: ["rust", "tokio", "k8s"],
        descriptionText:
          "## Responsibilities\n\nYou will own our ingestion pipeline, written in Rust with Tokio.\n\n## Requirements\n\nFive years of systems programming. Kubernetes experience is useful.",
        fingerprint: "rag-fp-rust",
        publishedAt: new Date("2026-11-20T00:00:00Z"),
      },
      {
        id: JOB_DJANGO,
        source: "REMOTIVE",
        sourceId: "rag-2",
        url: "https://example.com/django",
        title: "Django Developer",
        company: "Globex",
        location: "Lisbon",
        isRemote: false,
        workMode: "ONSITE",
        tags: ["python", "django"],
        descriptionText:
          "## Responsibilities\n\nMaintain a Django monolith and its Postgres database.\n\n## Requirements\n\nPython, Django, SQL.",
        fingerprint: "rag-fp-django",
        publishedAt: new Date("2025-01-10T00:00:00Z"),
      },
    ],
  });

  await client.learningItem.create({
    data: {
      id: LEARNING,
      title: "Asynchronous Rust",
      url: "https://example.com/async-rust",
      provider: "Rust Foundation",
      type: "DOC",
      skills: ["Rust", "Tokio"],
      summary: "Futures, tasks and the Tokio runtime explained.",
    },
  });

  await client.industryInsight.create({
    data: {
      id: INSIGHT,
      slug: "tech-software-development",
      salaryRanges: [],
      growthRate: 12.5,
      demandLevel: "HIGH",
      marketOutlook: "POSITIVE",
      topSkills: ["Rust", "TypeScript"],
      keyTrends: ["Systems rewrites in Rust"],
      recommendedSkills: ["Kubernetes"],
      nextUpdate: new Date("2027-01-01T00:00:00Z"),
    },
  });

  await client.industryUpdate.create({
    data: {
      id: UPDATE,
      industrySlug: "tech-finance",
      kind: "REGULATION",
      title: "New reporting rules for payment processors",
      summary: "Quarterly disclosure of settlement latency becomes mandatory.",
      url: "https://example.com/reg",
      source: "Regulator",
      publishedAt: new Date("2026-10-01T00:00:00Z"),
    },
  });

  await backfill({ model, limit: 50 });
  await indexDocument(PRIVATE_A, { model });
  await indexDocument(PRIVATE_B, { model });
});

afterAll(async () => {
  await wipe();
});

describe("indexDocument", () => {
  it("writes a document, its chunks and a vector per chunk", async () => {
    const document = await client.document.findUnique({
      where: { kind_refId: { kind: "JOB", refId: JOB_RUST } },
      include: { chunks: { orderBy: { position: "asc" } } },
    });

    expect(document).not.toBeNull();
    expect(document!.title).toBe("Senior Rust Engineer — Acme");
    expect(document!.chunks.length).toBeGreaterThan(0);

    // Prisma cannot select an Unsupported column, so the vectors are counted
    // in SQL. A NULL here means the raw UPDATE did not land.
    const [row] = await client.$queryRaw<{ missing: bigint }[]>`
      SELECT count(*) AS missing
        FROM chunk
       WHERE "documentId" = ${document!.id}
         AND embedding IS NULL
    `;
    expect(Number(row.missing)).toBe(0);
  });

  it("stores vectors of the pinned width", async () => {
    const [row] = await client.$queryRaw<{ dims: number }[]>`
      SELECT vector_dims(embedding) AS dims
        FROM chunk
       WHERE embedding IS NOT NULL
       LIMIT 1
    `;
    expect(row.dims).toBe(1024);
  });

  it("scopes a private document to its owner and leaves shared corpora unowned", async () => {
    const note = await client.document.findUnique({
      where: { kind_refId: { kind: "LEARNING_ITEM", refId: NOTE_A } },
    });
    const job = await client.document.findUnique({
      where: { kind_refId: { kind: "JOB", refId: JOB_RUST } },
    });

    expect(note!.userId).toBe(USER_A);
    expect(job!.userId).toBeNull();
  });

  it("skips an unchanged document without calling the provider", async () => {
    const before = model.doEmbedCalls.length;

    const result = await indexJob(JOB_RUST, { model });

    // The content hash is what makes a nightly re-index of 5,000 jobs
    // affordable on an allowance of 10,000 neurons a day.
    expect(result?.status).toBe("unchanged");
    expect(result?.tokensUsed).toBe(0);
    expect(model.doEmbedCalls.length).toBe(before);
  });

  it("re-embeds when the content changes, and replaces the old chunks", async () => {
    clearEmbeddingCache();
    const before = await client.chunk.count({
      where: { document: { kind: "JOB", refId: JOB_DJANGO } },
    });

    await client.job.update({
      where: { id: JOB_DJANGO },
      data: {
        descriptionText:
          "## Responsibilities\n\nMaintain a Django monolith.\n\n## Requirements\n\nPython and Celery. We are migrating to FastAPI this year, which is the main project.",
      },
    });

    const result = await indexJob(JOB_DJANGO, { model });
    expect(result?.status).toBe("updated");
    expect(result?.tokensUsed).toBeGreaterThan(0);

    const chunks = await client.chunk.findMany({
      where: { document: { kind: "JOB", refId: JOB_DJANGO } },
      orderBy: { position: "asc" },
    });

    // Positions stay contiguous from zero: @@unique([documentId, position])
    // would reject a stale row left behind by the replace.
    expect(chunks.map((chunk) => chunk.position)).toEqual(chunks.map((_, index) => index));
    expect(chunks.some((chunk) => chunk.text.includes("FastAPI"))).toBe(true);
    expect(chunks.some((chunk) => chunk.text.includes("Postgres database"))).toBe(false);
    expect(before).toBeGreaterThan(0);
  });

  it("re-embeds an unchanged document when a chunk lost its vector", async () => {
    // An interrupted backfill leaves a chunk that FTS can find and vector
    // search cannot — a lopsided index, with no error anywhere.
    const document = await client.document.findUniqueOrThrow({
      where: { kind_refId: { kind: "LEARNING_ITEM", refId: NOTE_A } },
    });
    await client.$executeRaw`
      UPDATE chunk SET embedding = NULL
       WHERE "documentId" = ${document.id} AND position = 0
    `;

    const result = await indexDocument(PRIVATE_A, { model });
    expect(result?.status).toBe("updated");

    const [row] = await client.$queryRaw<{ missing: bigint }[]>`
      SELECT count(*) AS missing FROM chunk
       WHERE "documentId" = ${document.id} AND embedding IS NULL
    `;
    expect(Number(row.missing)).toBe(0);
  });

  it("meters a user-scoped index against that user, and a shared one against nobody", async () => {
    await client.usageLedger.deleteMany({ where: { userId: USER_A } });
    clearEmbeddingCache();

    await indexDocument(PRIVATE_A, { model, force: true });
    await indexJob(JOB_RUST, { model, force: true });

    const ledger = await client.usageLedger.findMany({ where: { userId: USER_A } });
    expect(ledger).toHaveLength(1);
    expect(ledger[0].feature).toBe("EMBEDDING");
    expect(ledger[0].totalTokens).toBeGreaterThan(0);
  });

  it("drops the document when the source text becomes empty", async () => {
    const result = await indexDocument(
      { kind: "LEARNING_ITEM", refId: LEARNING, title: "Asynchronous Rust", text: "   " },
      { model },
    );

    expect(result.chunks).toBe(0);
    expect(
      await client.document.findUnique({
        where: { kind_refId: { kind: "LEARNING_ITEM", refId: LEARNING } },
      }),
    ).toBeNull();

    // Restore it for the retrieval tests below.
    await backfill({ model, kinds: ["LEARNING_ITEM"] });
  });

  it("removeDocument takes the chunks with it", async () => {
    const document = await client.document.findUniqueOrThrow({
      where: { kind_refId: { kind: "INDUSTRY_UPDATE", refId: UPDATE } },
    });

    expect(await removeDocument("INDUSTRY_UPDATE", UPDATE)).toBe(true);
    expect(await client.chunk.count({ where: { documentId: document.id } })).toBe(0);

    await backfill({ model, kinds: ["INDUSTRY_UPDATE"] });
  });
});

describe("repairMissingEmbeddings", () => {
  it("fills in vectors left NULL by an interrupted run", async () => {
    await client.$executeRaw`
      UPDATE chunk SET embedding = NULL
       WHERE id IN (SELECT id FROM chunk ORDER BY "createdAt" LIMIT 3)
    `;

    const { repaired } = await repairMissingEmbeddings({ model, limit: 10 });
    expect(repaired).toBe(3);

    const [row] = await client.$queryRaw<{ missing: bigint }[]>`
      SELECT count(*) AS missing FROM chunk WHERE embedding IS NULL
    `;
    expect(Number(row.missing)).toBe(0);
  });

  it("does nothing when there is nothing to repair", async () => {
    expect(await repairMissingEmbeddings({ model })).toEqual({ repaired: 0, tokensUsed: 0 });
  });
});

describe("retrieve", () => {
  beforeEach(() => {
    clearEmbeddingCache();
  });

  it("returns nothing for a blank query without touching the database", async () => {
    expect(await retrieve("   ", { embeddingModel: model })).toEqual([]);
  });

  it("finds the posting that matches the query", async () => {
    const results = await retrieve("rust tokio ingestion pipeline", {
      embeddingModel: model,
      filters: { kinds: ["JOB"] },
      limit: 5,
    });

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].refId).toBe(JOB_RUST);
    expect(results[0].kind).toBe("JOB");
    expect(results[0].title).toBe("Senior Rust Engineer — Acme");
    expect(results[0].text).toMatch(/Rust/i);
  });

  it("reports which leg found each chunk, and both when they agree", async () => {
    const results = await retrieve("rust tokio", {
      embeddingModel: model,
      filters: { kinds: ["JOB", "LEARNING_ITEM"] },
      limit: 10,
    });

    // Both legs must actually run: a hybrid search where one leg silently
    // returns nothing is just the other leg with extra latency.
    expect(results.some((result) => result.vectorRank !== null)).toBe(true);
    expect(results.some((result) => result.textRank !== null)).toBe(true);
    expect(results.some((result) => result.legs.length === 2)).toBe(true);

    for (const result of results) {
      if (result.legs.includes("vector")) {
        // The ANN leg returns the nearest candidates whatever their distance,
        // so a chunk sharing no vocabulary with the query legitimately scores
        // 0. What must hold is that the number is a real cosine similarity.
        expect(result.similarity).toBeGreaterThanOrEqual(-1);
        expect(result.similarity).toBeLessThanOrEqual(1);
      }
      if (result.legs.includes("text")) expect(result.textScore).toBeGreaterThan(0);
    }
  });

  it("orders by the fused score, descending", async () => {
    const results = await retrieve("kubernetes", { embeddingModel: model, limit: 10 });
    const scores = results.map((result) => result.score);

    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("honours the limit", async () => {
    const results = await retrieve("rust", { embeddingModel: model, limit: 2 });
    expect(results).toHaveLength(2);
  });

  it("searches only shared corpora when no user is given", async () => {
    const results = await retrieve("rust experience", { embeddingModel: model, limit: 20 });

    expect(results.length).toBeGreaterThan(0);
    expect(results.every((result) => ![NOTE_A, NOTE_B].includes(result.refId))).toBe(true);
  });

  it("includes the caller's own document", async () => {
    const results = await retrieve("rust ingestion service tokio", {
      embeddingModel: model,
      filters: { userId: USER_A },
      limit: 20,
    });

    expect(results.some((result) => result.refId === NOTE_A)).toBe(true);
  });

  it("never returns another user's document", async () => {
    // The one result in this suite that is a security property rather than a
    // quality one. "Rust-coloured caramel" is in B's document precisely so that
    // a leak would rank, not hide.
    const results = await retrieve("rust caramel pastry chef", {
      embeddingModel: model,
      filters: { userId: USER_A },
      limit: 20,
    });

    expect(results.some((result) => result.refId === NOTE_B)).toBe(false);
  });

  it("restricts to the requested corpora", async () => {
    const results = await retrieve("rust", {
      embeddingModel: model,
      filters: { kinds: ["LEARNING_ITEM"] },
      limit: 10,
    });

    expect(results.length).toBeGreaterThan(0);
    expect(results.every((result) => result.kind === "LEARNING_ITEM")).toBe(true);
  });

  it("restricts to specific source rows", async () => {
    const results = await retrieve("requirements", {
      embeddingModel: model,
      filters: { refIds: [JOB_DJANGO] },
      limit: 10,
    });

    expect(results.length).toBeGreaterThan(0);
    expect(results.every((result) => result.refId === JOB_DJANGO)).toBe(true);
  });

  it("filters remote postings inside the query, not after it", async () => {
    const results = await retrieve("responsibilities requirements", {
      embeddingModel: model,
      filters: { kinds: ["JOB"], remoteOnly: true },
      limit: 10,
    });

    // Post-filtering an ANN result is how a hybrid search returns an empty
    // page: ask for the 20 nearest chunks, keep the remote ones, find none.
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((result) => result.refId === JOB_RUST)).toBe(true);
  });

  it("filters stale postings by publishedAt", async () => {
    const results = await retrieve("responsibilities requirements", {
      embeddingModel: model,
      filters: { kinds: ["JOB"], publishedAfter: new Date("2026-01-01T00:00:00Z") },
      limit: 10,
    });

    expect(results.length).toBeGreaterThan(0);
    expect(results.every((result) => result.refId === JOB_RUST)).toBe(true);
  });

  it("applies a kind-specific filter only to that kind", async () => {
    const results = await retrieve("rust", {
      embeddingModel: model,
      filters: { kinds: ["JOB", "LEARNING_ITEM"], remoteOnly: true },
      limit: 20,
    });

    // `remoteOnly` constrains jobs; a learning item has no remoteness and must
    // not be filtered out by it.
    expect(results.some((result) => result.kind === "LEARNING_ITEM")).toBe(true);
    expect(results.some((result) => result.refId === JOB_DJANGO)).toBe(false);
  });

  it("filters industry documents by slug, leaving other kinds alone", async () => {
    const results = await retrieve("rust systems rewrites regulation", {
      embeddingModel: model,
      filters: {
        kinds: ["INDUSTRY_INSIGHT", "INDUSTRY_UPDATE", "JOB"],
        industrySlug: "tech-software-development",
      },
      limit: 20,
    });

    expect(results.some((result) => result.kind === "INDUSTRY_INSIGHT")).toBe(true);
    expect(results.some((result) => result.refId === UPDATE)).toBe(false);
    expect(results.some((result) => result.kind === "JOB")).toBe(true);
  });

  it("carries the metadata a citation needs", async () => {
    const [result] = await retrieve("rust tokio", {
      embeddingModel: model,
      filters: { kinds: ["JOB"] },
      limit: 1,
    });

    expect(result.meta).toMatchObject({ company: "Acme", url: "https://example.com/rust" });
    expect(result.chunkId).toBeTruthy();
    expect(result.position).toBeGreaterThanOrEqual(0);
    expect(result.tokenCount).toBeGreaterThan(0);
  });

  it("answers a long query on full text, where requiring every term would find nothing", async () => {
    // The shape grounding sends: a whole posting, far more words than any one
    // chunk contains.
    const description =
      "We are hiring a backend engineer to own an ingestion pipeline. You will work " +
      "with Rust and Tokio, deploy to Kubernetes, mentor colleagues, write design " +
      "documents, join the on-call rotation and talk to customers every week.";

    const results = await retrieve(description, {
      legs: ["text"],
      filters: { kinds: ["JOB"] },
      limit: 5,
    });

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].refId).toBe(JOB_RUST);
  });

  it("still requires every term of a short query", async () => {
    // "django" and "tokio" never share a posting.
    const results = await retrieve("django tokio", { legs: ["text"], filters: { kinds: ["JOB"] } });
    expect(results).toEqual([]);
  });

  it("still answers when only full-text search can match", async () => {
    // A rare token the embedding blurs away but FTS matches exactly.
    const results = await retrieve("viennoiserie", {
      embeddingModel: model,
      filters: { userId: USER_B, kinds: ["LEARNING_ITEM"] },
      limit: 5,
    });

    expect(results.some((result) => result.refId === NOTE_B)).toBe(true);
  });
});

/**
 * No embedding provider: a fresh clone, or a deployment without Cloudflare
 * credentials. Retrieval is hybrid, and its full-text leg needs no model, so
 * documents are still indexed (vectors NULL) and search still answers.
 *
 * Skipped when the environment does configure a provider, since then there is
 * no way to be without one.
 */
describe.skipIf(resolveEmbeddingModel() !== null)("with no embedding provider", () => {
  const document = {
    kind: "LEARNING_ITEM" as const,
    refId: TEXT_ONLY,
    title: "Zymurgy for engineers",
    text: "## Fermentation\n\nA field guide to zymurgy: yeast, wort and the chemistry of brewing.",
  };

  beforeEach(async () => {
    clearEmbeddingCache();
    await client.document.deleteMany({ where: { refId: TEXT_ONLY } });
  });

  async function nullVectors(): Promise<{ chunks: number; missing: number }> {
    const [row] = await client.$queryRaw<{ chunks: bigint; missing: bigint }[]>`
      SELECT count(*) AS chunks, count(*) FILTER (WHERE c.embedding IS NULL) AS missing
        FROM chunk c JOIN document d ON d.id = c."documentId"
       WHERE d."refId" = ${TEXT_ONLY}
    `;
    return { chunks: Number(row.chunks), missing: Number(row.missing) };
  }

  it("indexes the text, leaving the vectors for later", async () => {
    const result = await indexDocument(document);

    expect(result.status).toBe("created");
    expect(result.tokensUsed).toBe(0);
    expect(result.embedded).toBe(0);

    const { chunks, missing } = await nullVectors();
    expect(chunks).toBeGreaterThan(0);
    expect(missing).toBe(chunks);
  });

  it("does not re-chunk an unchanged document because its vectors are missing", async () => {
    await indexDocument(document);
    expect((await indexDocument(document)).status).toBe("unchanged");
  });

  it("answers from full text alone", async () => {
    await indexDocument(document);

    const results = await retrieve("zymurgy", { filters: { kinds: ["LEARNING_ITEM"] } });

    expect(results.map((result) => result.refId)).toContain(TEXT_ONLY);
    expect(results.every((result) => result.vectorRank === null)).toBe(true);
  });

  it("still refuses a vector-only search, which text cannot stand in for", async () => {
    await expect(retrieve("zymurgy", { legs: ["vector"] })).rejects.toBeInstanceOf(NoProviderError);
  });

  it("leaves repair with nothing to do, instead of failing the nightly task", async () => {
    await indexDocument(document);
    expect(await repairMissingEmbeddings()).toEqual({ repaired: 0, tokensUsed: 0 });
  });

  it("fills the vectors in once a provider exists", async () => {
    await indexDocument(document);
    expect((await nullVectors()).missing).toBeGreaterThan(0);

    const result = await indexDocument(document, { model });

    expect(result.status).toBe("updated");
    expect((await nullVectors()).missing).toBe(0);
  });
});

describe("retrieve, when the query embedding fails", () => {
  const failing = new MockEmbeddingModelV4({
    modelId: "down",
    doEmbed: async () => {
      throw new Error("503 from the provider");
    },
  });

  beforeEach(() => {
    clearEmbeddingCache();
  });

  it("falls back to full text instead of failing the request", async () => {
    const results = await retrieve("viennoiserie", {
      embeddingModel: failing,
      filters: { userId: USER_B, kinds: ["LEARNING_ITEM"] },
    });

    expect(results.some((result) => result.refId === NOTE_B)).toBe(true);
    expect(results.every((result) => result.vectorRank === null)).toBe(true);
  });

  it("but a vector-only search reports the failure", async () => {
    await expect(
      retrieve("viennoiserie", { embeddingModel: failing, legs: ["vector"] }),
    ).rejects.toThrow();
  });
});

describe("the HNSW index", () => {
  it("is used for the cosine ANN query", async () => {
    // With a handful of rows the planner would rightly prefer a sequential
    // scan, so sequential scans are disabled to ask a different question: can
    // this index serve this query at all? If the opclass and the operator
    // disagreed — `vector_cosine_ops` against `<->` rather than `<=>` — the
    // planner could not use it even when forced, and every search would
    // silently fall back to a full scan as the corpus grew.
    const vector = `[${Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0)).join(",")}]`;

    const plan = await client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('enable_seqscan', 'off', true)`;
      return tx.$queryRaw<Record<string, string>[]>`
        EXPLAIN SELECT id FROM chunk
         WHERE embedding IS NOT NULL
         ORDER BY embedding <=> ${vector}::vector
         LIMIT 5
      `;
    });

    const text = plan.map((row) => Object.values(row).join(" ")).join("\n");
    expect(text).toContain("chunk_embedding_hnsw_idx");
  });
});
