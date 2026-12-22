import "server-only";

import type { EmbeddingModel } from "ai";

import type { DocumentKind } from "@/generated/prisma/enums";
import { Prisma } from "@/generated/prisma/client";
import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import { WORKERS_AI_EMBEDDING_MODEL } from "@/server/ai/models";
import { resolveEmbeddingModel } from "@/server/ai/providers";
import { meterUsage } from "@/server/ai/quota";
import { chunkText, type TextChunk } from "@/server/rag/chunk";
import { contentHash, embedTexts, toVectorLiteral } from "@/server/rag/embed";

const logger = log("rag:index");

/**
 * The indexer: rows in, `Document` + `Chunk` out.
 *
 * Two things shape every decision here.
 *
 * **Prisma cannot touch the embedding.** `chunk.embedding` is
 * `Unsupported("vector(1024)")`, so Prisma Client can neither read nor write
 * it. Rows are therefore created with the ORM (which supplies the cuid and
 * respects the schema) and the vectors are written in one batched raw `UPDATE`
 * behind it. Doing the whole insert in raw SQL would mean hand-generating ids
 * and restating defaults.
 *
 * **Embedding is the expensive step and must be skipped whenever possible.**
 * `Document.contentHash` is the durable guard: if the rendered text is
 * byte-identical to what was indexed last time, the document is left alone and
 * nothing is sent to the provider. That is what makes a nightly re-index of
 * 5,000 jobs affordable on an allowance of 10,000 neurons a day.
 *
 * Embeddings are computed *before* the transaction opens, so a slow provider
 * never holds a database transaction open.
 *
 * **No embedding provider is not a reason to index nothing.** Retrieval is
 * hybrid, and its full-text leg needs only the chunk text, which Postgres
 * turns into `searchVector` itself. So with no provider configured — a fresh
 * clone, or a deployment without Cloudflare credentials — documents are still
 * chunked and stored, with a NULL embedding. Search then runs on full text
 * alone, and the vectors arrive later: `embeddings:repair` fills every NULL
 * once a provider exists. Indexing used to throw here instead, which left the
 * index empty and switched off the half of retrieval that never needed a model.
 */

/** True when chunks can be embedded now: a test model, or a configured provider. */
function canEmbed(model?: EmbeddingModel): boolean {
  return Boolean(model ?? resolveEmbeddingModel());
}

/** What any of the five corpora is reduced to before chunking. */
export type IndexableDocument = {
  kind: DocumentKind;
  /** Primary key of the source row. `@@unique([kind, refId])` on Document. */
  refId: string;
  /** Set for user-private documents (resumes); null for shared corpora. */
  userId?: string | null;
  title: string;
  /** Markdown. Headings become the chunks' breadcrumbs. */
  text: string;
  /** Denormalised fields for citations, so rendering a source needs no join. */
  meta?: Record<string, unknown>;
};

export type IndexOptions = {
  /** Re-embed even when the content hash is unchanged. */
  force?: boolean;
  signal?: AbortSignal;
  /** Test seam, passed through to the embedder. */
  model?: EmbeddingModel;
};

export type IndexResult = {
  documentId: string;
  status: "created" | "updated" | "unchanged";
  chunks: number;
  /** Chunks sent to the provider. Lower than `chunks` when the cache hit. */
  embedded: number;
  tokensUsed: number;
};

/** Vectors per raw UPDATE. A 1024-float literal is ~20KB of statement text. */
const VECTOR_UPDATE_BATCH = 50;

export async function indexDocument(
  input: IndexableDocument,
  options: IndexOptions = {},
): Promise<IndexResult> {
  const text = input.text.trim();
  const hash = contentHash(`${input.title}\n\n${text}`);

  const existing = await client.document.findUnique({
    where: { kind_refId: { kind: input.kind, refId: input.refId } },
    select: { id: true, contentHash: true, _count: { select: { chunks: true } } },
  });

  /**
   * The cheap path. `chunks > 0` is part of the condition on purpose: a
   * document whose chunking was interrupted has a stored hash but no chunks,
   * and skipping it on the hash alone would leave it permanently unsearchable.
   */
  const embeddable = canEmbed(options.model);

  // Missing vectors only make a document stale when they could be filled now;
  // without a provider, every chunk is NULL by design.
  if (
    existing &&
    !options.force &&
    existing.contentHash === hash &&
    existing._count.chunks > 0 &&
    (!embeddable || (await missingEmbeddings(existing.id)) === 0)
  ) {
    return {
      documentId: existing.id,
      status: "unchanged",
      chunks: existing._count.chunks,
      embedded: 0,
      tokensUsed: 0,
    };
  }

  if (!text) {
    // A source row with no body (a job posting that arrived as a title only).
    // Dropping its chunks is right: an empty document must not stay indexed
    // with stale text.
    if (existing) await client.document.delete({ where: { id: existing.id } });
    return {
      documentId: existing?.id ?? "",
      status: existing ? "updated" : "unchanged",
      chunks: 0,
      embedded: 0,
      tokensUsed: 0,
    };
  }

  const chunks = chunkText(text);
  if (chunks.length === 0) {
    return {
      documentId: existing?.id ?? "",
      status: "unchanged",
      chunks: 0,
      embedded: 0,
      tokensUsed: 0,
    };
  }

  const { embeddings, tokensUsed, cacheHits } = embeddable
    ? await embedTexts(
        chunks.map((chunk) => chunk.text),
        { model: options.model, signal: options.signal },
      )
    : // Text only: stored for full-text search, vectors left NULL for repair.
      { embeddings: [] as number[][], tokensUsed: 0, cacheHits: chunks.length };

  const documentId = await writeDocument({ input, hash, chunks, embeddings });

  // User-scoped indexing is metered against the person whose data it is;
  // shared corpora have nobody to meter.
  if (input.userId && tokensUsed > 0) {
    await meterUsage({
      userId: input.userId,
      feature: "EMBEDDING",
      provider: "WORKERS_AI",
      model: WORKERS_AI_EMBEDDING_MODEL,
      tokens: tokensUsed,
    });
  }

  logger.debug(
    { kind: input.kind, refId: input.refId, chunks: chunks.length, tokensUsed },
    "indexed document",
  );

  return {
    documentId,
    status: existing ? "updated" : "created",
    chunks: chunks.length,
    embedded: chunks.length - cacheHits,
    tokensUsed,
  };
}

/**
 * Upserts the document, replaces its chunks, writes the vectors.
 *
 * Chunks are replaced wholesale rather than diffed. A diff would have to match
 * old positions to new ones, and since the text changed (that is the only way
 * to get here) every position after the first edit has shifted anyway. The
 * embedder's content cache means unchanged chunks are not re-embedded even
 * though they are re-inserted.
 */
async function writeDocument(args: {
  input: IndexableDocument;
  hash: string;
  chunks: TextChunk[];
  embeddings: number[][];
}): Promise<string> {
  const { input, hash, chunks, embeddings } = args;

  return client.$transaction(
    async (tx) => {
      const document = await tx.document.upsert({
        where: { kind_refId: { kind: input.kind, refId: input.refId } },
        create: {
          kind: input.kind,
          refId: input.refId,
          userId: input.userId ?? null,
          title: input.title,
          contentHash: hash,
          meta: (input.meta ?? null) as Prisma.InputJsonValue,
        },
        update: {
          userId: input.userId ?? null,
          title: input.title,
          contentHash: hash,
          meta: (input.meta ?? null) as Prisma.InputJsonValue,
        },
        select: { id: true },
      });

      await tx.chunk.deleteMany({ where: { documentId: document.id } });

      await tx.chunk.createMany({
        data: chunks.map((chunk) => ({
          documentId: document.id,
          position: chunk.position,
          text: chunk.text,
          tokenCount: chunk.tokenCount,
        })),
      });

      // `embeddings` is empty when indexing text only (see canEmbed).
      for (let offset = 0; offset < embeddings.length; offset += VECTOR_UPDATE_BATCH) {
        const slice = chunks.slice(offset, offset + VECTOR_UPDATE_BATCH);
        const rows = Prisma.join(
          slice.map(
            (chunk, index) =>
              Prisma.sql`(${chunk.position}::int, ${toVectorLiteral(embeddings[offset + index])}::vector)`,
          ),
        );

        await tx.$executeRaw`
          UPDATE chunk AS c
             SET embedding = v.embedding
            FROM (VALUES ${rows}) AS v(position, embedding)
           WHERE c."documentId" = ${document.id}
             AND c.position = v.position
        `;
      }

      return document.id;
    },
    // Embeddings are already computed, so this is pure database work; the
    // default 5s is tight only for a very large document.
    { timeout: 30_000 },
  );
}

async function missingEmbeddings(documentId: string): Promise<number> {
  const [row] = await client.$queryRaw<{ count: bigint }[]>`
    SELECT count(*) AS count
      FROM chunk
     WHERE "documentId" = ${documentId}
       AND embedding IS NULL
  `;
  return Number(row?.count ?? 0);
}

/** Drops a document and its chunks. Called when the source row is deleted. */
export async function removeDocument(kind: DocumentKind, refId: string): Promise<boolean> {
  const deleted = await client.document.deleteMany({ where: { kind, refId } });
  return deleted.count > 0;
}

// ===========================================================================
// Per-corpus renderers
//
// Each turns one row into markdown. Headings matter: the chunker uses them for
// the breadcrumb that makes a retrieved passage attributable, so "Requirements"
// and "Responsibilities" are worth emitting as real headings rather than bold
// text.
// ===========================================================================

type JobRow = {
  id: string;
  title: string;
  company: string;
  location: string | null;
  isRemote: boolean;
  workMode: string | null;
  employmentType: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  tags: string[];
  descriptionText: string | null;
  url: string;
  source: string;
  publishedAt: Date | null;
};

export function renderJob(job: JobRow): IndexableDocument {
  const facts = [
    job.company,
    job.location,
    job.isRemote ? "Remote" : job.workMode,
    job.employmentType?.toLowerCase().replace(/_/g, " "),
    formatSalary(job),
  ].filter(Boolean);

  const sections = [`# ${job.title}`, facts.join(" · ")];
  if (job.tags.length > 0) sections.push(`## Tags\n\n${job.tags.join(", ")}`);
  if (job.descriptionText?.trim()) sections.push(`## Description\n\n${job.descriptionText.trim()}`);

  return {
    kind: "JOB",
    refId: job.id,
    title: `${job.title} — ${job.company}`,
    text: sections.join("\n\n"),
    meta: {
      company: job.company,
      location: job.location,
      isRemote: job.isRemote,
      url: job.url,
      source: job.source,
      publishedAt: job.publishedAt?.toISOString() ?? null,
    },
  };
}

function formatSalary(
  job: Pick<JobRow, "salaryMin" | "salaryMax" | "salaryCurrency">,
): string | null {
  if (job.salaryMin == null && job.salaryMax == null) return null;
  const currency = job.salaryCurrency ?? "";
  const range =
    job.salaryMin != null && job.salaryMax != null
      ? `${job.salaryMin.toLocaleString()}–${job.salaryMax.toLocaleString()}`
      : (job.salaryMin ?? job.salaryMax)!.toLocaleString();
  return `${range} ${currency}`.trim();
}

type ResumeRow = {
  id: string;
  userId: string;
  title: string;
  content: string;
  isPrimary: boolean;
};

export function renderResume(resume: ResumeRow): IndexableDocument {
  return {
    kind: "RESUME",
    refId: resume.id,
    // The only user-scoped corpus. `userId` here is what stops one person's
    // resume reaching another person's retrieval.
    userId: resume.userId,
    title: resume.title,
    // Already markdown, with the headings the user wrote.
    text: resume.content,
    meta: { isPrimary: resume.isPrimary },
  };
}

type IndustryInsightRow = {
  id: string;
  slug: string;
  growthRate: number;
  demandLevel: string;
  marketOutlook: string;
  topSkills: string[];
  keyTrends: string[];
  recommendedSkills: string[];
  lastUpdated: Date;
};

export function renderIndustryInsight(insight: IndustryInsightRow): IndexableDocument {
  const text = [
    `# Industry outlook: ${insight.slug}`,
    [
      `Growth rate: ${insight.growthRate}% per year`,
      `Demand: ${insight.demandLevel.toLowerCase()}`,
      `Outlook: ${insight.marketOutlook.toLowerCase()}`,
    ].join(" · "),
    `## In-demand skills\n\n${insight.topSkills.join(", ")}`,
    `## Key trends\n\n${insight.keyTrends.map((trend) => `- ${trend}`).join("\n")}`,
    `## Recommended skills\n\n${insight.recommendedSkills.join(", ")}`,
  ].join("\n\n");

  return {
    kind: "INDUSTRY_INSIGHT",
    refId: insight.id,
    title: `Industry outlook: ${insight.slug}`,
    text,
    meta: { industrySlug: insight.slug, lastUpdated: insight.lastUpdated.toISOString() },
  };
}

type IndustryUpdateRow = {
  id: string;
  industrySlug: string;
  kind: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  publishedAt: Date;
};

export function renderIndustryUpdate(update: IndustryUpdateRow): IndexableDocument {
  return {
    kind: "INDUSTRY_UPDATE",
    refId: update.id,
    title: update.title,
    text: [
      `# ${update.title}`,
      `${update.source} · ${update.kind.toLowerCase().replace(/_/g, " ")} · ${update.publishedAt.toISOString().slice(0, 10)}`,
      update.summary,
    ].join("\n\n"),
    meta: {
      industrySlug: update.industrySlug,
      url: update.url,
      source: update.source,
      publishedAt: update.publishedAt.toISOString(),
    },
  };
}

type LearningItemRow = {
  id: string;
  title: string;
  url: string;
  provider: string | null;
  type: string;
  skills: string[];
  level: string | null;
  estimatedMinutes: number | null;
  summary: string | null;
};

export function renderLearningItem(item: LearningItemRow): IndexableDocument {
  const facts = [
    item.provider,
    item.type.toLowerCase(),
    item.level?.toLowerCase(),
    item.estimatedMinutes ? `${item.estimatedMinutes} min` : null,
  ].filter(Boolean);

  return {
    kind: "LEARNING_ITEM",
    refId: item.id,
    title: item.title,
    text: [
      `# ${item.title}`,
      facts.join(" · "),
      item.skills.length > 0 ? `## Skills\n\n${item.skills.join(", ")}` : "",
      item.summary ?? "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    meta: { url: item.url, provider: item.provider, skills: item.skills },
  };
}

// ===========================================================================
// Row-level entry points
// ===========================================================================

export async function indexJob(jobId: string, options?: IndexOptions): Promise<IndexResult | null> {
  const job = await client.job.findUnique({ where: { id: jobId } });
  if (!job) return null;
  return indexDocument(renderJob(job), options);
}

export async function indexResume(
  resumeId: string,
  options?: IndexOptions,
): Promise<IndexResult | null> {
  const resume = await client.resume.findUnique({ where: { id: resumeId } });
  if (!resume) return null;
  return indexDocument(renderResume(resume), options);
}

export async function indexIndustryInsight(
  insightId: string,
  options?: IndexOptions,
): Promise<IndexResult | null> {
  const insight = await client.industryInsight.findUnique({ where: { id: insightId } });
  if (!insight) return null;
  return indexDocument(renderIndustryInsight(insight), options);
}

export async function indexIndustryUpdate(
  updateId: string,
  options?: IndexOptions,
): Promise<IndexResult | null> {
  const update = await client.industryUpdate.findUnique({ where: { id: updateId } });
  if (!update) return null;
  return indexDocument(renderIndustryUpdate(update), options);
}

export async function indexLearningItem(
  itemId: string,
  options?: IndexOptions,
): Promise<IndexResult | null> {
  const item = await client.learningItem.findUnique({ where: { id: itemId } });
  if (!item) return null;
  return indexDocument(renderLearningItem(item), options);
}

// ===========================================================================
// Backfill
// ===========================================================================

export type BackfillOptions = IndexOptions & {
  kinds?: DocumentKind[];
  /** Rows per corpus. The neuron budget, not the row count, is the limit. */
  limit?: number;
  onProgress?: (progress: { kind: DocumentKind; done: number; total: number }) => void;
};

export type BackfillSummary = {
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  chunks: number;
  tokensUsed: number;
  byKind: Partial<Record<DocumentKind, number>>;
};

const ALL_KINDS: DocumentKind[] = [
  "JOB",
  "RESUME",
  "INDUSTRY_INSIGHT",
  "INDUSTRY_UPDATE",
  "LEARNING_ITEM",
];

/**
 * Indexes every row of every selected corpus. Driven by
 * `cron:embeddings:backfill` in task 5.2.
 *
 * Deliberately sequential: concurrency belongs in the embedder, which bounds
 * it against the shared account budget. Running documents in parallel here
 * would multiply that bound by the number of documents in flight.
 *
 * One failing document does not stop the run — a single malformed job posting
 * must not block the other 4,999 — but it is counted and logged.
 */
export async function backfill(options: BackfillOptions = {}): Promise<BackfillSummary> {
  const kinds = options.kinds ?? ALL_KINDS;
  const limit = options.limit ?? 1_000;

  const summary: BackfillSummary = {
    created: 0,
    updated: 0,
    unchanged: 0,
    failed: 0,
    chunks: 0,
    tokensUsed: 0,
    byKind: {},
  };

  for (const kind of kinds) {
    const documents = await loadCorpus(kind, limit);

    for (const [index, document] of documents.entries()) {
      options.signal?.throwIfAborted();

      try {
        const result = await indexDocument(document, options);
        summary[result.status]++;
        summary.chunks += result.chunks;
        summary.tokensUsed += result.tokensUsed;
        summary.byKind[kind] = (summary.byKind[kind] ?? 0) + 1;
      } catch (error) {
        summary.failed++;
        logger.error(
          {
            kind,
            refId: document.refId,
            err: error instanceof Error ? error.message : "unknown",
          },
          "failed to index document",
        );
      }

      options.onProgress?.({ kind, done: index + 1, total: documents.length });
    }
  }

  logger.info(summary, "backfill complete");
  return summary;
}

async function loadCorpus(kind: DocumentKind, limit: number): Promise<IndexableDocument[]> {
  switch (kind) {
    case "JOB": {
      const rows = await client.job.findMany({
        orderBy: { ingestedAt: "desc" },
        take: limit,
      });
      return rows.map(renderJob);
    }
    case "RESUME": {
      const rows = await client.resume.findMany({ orderBy: { updatedAt: "desc" }, take: limit });
      return rows.map(renderResume);
    }
    case "INDUSTRY_INSIGHT": {
      const rows = await client.industryInsight.findMany({ take: limit });
      return rows.map(renderIndustryInsight);
    }
    case "INDUSTRY_UPDATE": {
      const rows = await client.industryUpdate.findMany({
        orderBy: { publishedAt: "desc" },
        take: limit,
      });
      return rows.map(renderIndustryUpdate);
    }
    case "LEARNING_ITEM": {
      const rows = await client.learningItem.findMany({ take: limit });
      return rows.map(renderLearningItem);
    }
  }
}

/**
 * Repairs chunks left without a vector by an interrupted run.
 *
 * A chunk with a NULL embedding is invisible to vector search but still found
 * by FTS, so the symptom is a quietly lopsided index rather than an error —
 * worth a dedicated, cheap sweep the scheduler can run often.
 */
export async function repairMissingEmbeddings(
  options: { limit?: number } & IndexOptions = {},
): Promise<{ repaired: number; tokensUsed: number }> {
  const limit = options.limit ?? 500;

  // Nothing to repair with. Not an error: text-only indexing is a supported
  // state, and this task runs nightly whether or not a provider is configured.
  if (!canEmbed(options.model)) return { repaired: 0, tokensUsed: 0 };

  const orphans = await client.$queryRaw<{ id: string; text: string }[]>`
    SELECT id, text
      FROM chunk
     WHERE embedding IS NULL
     ORDER BY "createdAt"
     LIMIT ${limit}
  `;
  if (orphans.length === 0) return { repaired: 0, tokensUsed: 0 };

  const { embeddings, tokensUsed } = await embedTexts(
    orphans.map((chunk) => chunk.text),
    { model: options.model, signal: options.signal },
  );

  for (let offset = 0; offset < orphans.length; offset += VECTOR_UPDATE_BATCH) {
    const slice = orphans.slice(offset, offset + VECTOR_UPDATE_BATCH);
    const rows = Prisma.join(
      slice.map(
        (chunk, index) =>
          Prisma.sql`(${chunk.id}, ${toVectorLiteral(embeddings[offset + index])}::vector)`,
      ),
    );

    await client.$executeRaw`
      UPDATE chunk AS c
         SET embedding = v.embedding
        FROM (VALUES ${rows}) AS v(id, embedding)
       WHERE c.id = v.id
    `;
  }

  logger.info({ repaired: orphans.length, tokensUsed }, "repaired missing embeddings");
  return { repaired: orphans.length, tokensUsed };
}
