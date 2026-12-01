-- Runs once, only when the data directory is first initialised.
--
-- The migrations in prisma/migrations also CREATE EXTENSION IF NOT EXISTS for
-- these, because a deployed database never runs this script. This file exists
-- so that a fresh local container is usable before any migration has run.

CREATE EXTENSION IF NOT EXISTS vector;   -- pgvector: embeddings + HNSW/IVFFlat
CREATE EXTENSION IF NOT EXISTS pg_trgm;  -- trigram: company/title autocomplete

-- Fail loudly here rather than three phases later with a confusing error.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    RAISE EXCEPTION 'pgvector extension failed to install';
  END IF;
END
$$;
