-- Constraints and indexes that the Prisma schema language cannot express.
--
-- Three groups:
--   1. a PARTIAL unique index (Prisma has no WHERE clause on @@unique)
--   2. full-text search columns + GIN indexes (the keyword half of hybrid RAG)
--   3. the pgvector HNSW index, explicitly tuned
--
-- All statements are idempotent so re-running against a partially-migrated
-- database is safe.

-- ---------------------------------------------------------------------------
-- 1. At most one primary resume per user.
--
-- @@unique([userId, isPrimary]) would be wrong: it would also forbid a user
-- having two non-primary resumes, because (user_id, false) would have to be
-- unique as well. Only a partial index expresses the real rule.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS resume_one_primary_per_user
  ON "resume" ("userId")
  WHERE "isPrimary";

-- ---------------------------------------------------------------------------
-- 2. Full-text search.
--
-- Retrieval is hybrid: pgvector ANN finds semantically similar passages, and
-- Postgres FTS catches exact tokens that embeddings blur away — "Rust", "k8s",
-- "Section 174". Job matching needs both, so each searchable text column gets
-- a STORED generated tsvector plus a GIN index.
-- ---------------------------------------------------------------------------
ALTER TABLE "job"
  ADD COLUMN IF NOT EXISTS "searchVector" tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce("title", '')), 'A') ||
    setweight(to_tsvector('english', coalesce("company", '')), 'B') ||
    setweight(to_tsvector('english', coalesce("descriptionText", '')), 'C')
  ) STORED;

CREATE INDEX IF NOT EXISTS job_search_vector_idx
  ON "job" USING GIN ("searchVector");

ALTER TABLE "chunk"
  ADD COLUMN IF NOT EXISTS "searchVector" tsvector
  GENERATED ALWAYS AS (to_tsvector('english', coalesce("text", ''))) STORED;

CREATE INDEX IF NOT EXISTS chunk_search_vector_idx
  ON "chunk" USING GIN ("searchVector");

-- Trigram indexes for company/title autocomplete and fuzzy dedupe lookups.
CREATE INDEX IF NOT EXISTS job_company_trgm_idx
  ON "job" USING GIN ("company" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS job_title_trgm_idx
  ON "job" USING GIN ("title" gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- 3. pgvector HNSW index on chunk embeddings.
--
-- Cosine distance (`<=>`), matching the normalised output of bge-m3.
--
-- The defaults (m=16, ef_construction=64) trade recall for build speed. These
-- values raise graph connectivity and build-time search breadth, which is the
-- right trade here: embeddings are written once by a scheduled backfill and
-- read on every search.
--
-- ef_search is a session GUC, not an index parameter, so src/server/rag sets
-- it per query rather than here.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS chunk_embedding_hnsw_idx
  ON "chunk" USING hnsw ("embedding" vector_cosine_ops)
  WITH (m = 24, ef_construction = 128);
