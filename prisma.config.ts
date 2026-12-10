/**
 * Prisma CLI configuration.
 *
 * Prisma 7 no longer accepts `url` in the schema's datasource block, so the
 * connection string used by `migrate`, `db` and `studio` is declared here.
 * The runtime client does not read this file — it is given a driver adapter in
 * src/lib/prisma.ts.
 *
 * `env()` is Prisma's own helper and throws a clear error when the variable is
 * missing, so it is deliberately not routed through src/env.ts (which is a
 * Next.js-side module and not loadable from the CLI).
 *
 * The dotenv import is required: Prisma's env() helper reads process.env but
 * the CLI does not populate it from .env before evaluating this file.
 */
import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "bun run prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
    /**
     * Needed by `prisma migrate diff --from-migrations`, which is how a
     * migration gets written here.
     *
     * `migrate dev` cannot be used in this project: `job.searchVector` and
     * `chunk.searchVector` are STORED generated tsvector columns that exist
     * only in migration SQL, because Prisma's schema language cannot express
     * them. Every `migrate dev` therefore reads them as drift and offers to
     * drop both columns along with their GIN indexes. The workflow is to diff
     * the migrations directory against the schema, keep the additive
     * statements, and apply with `migrate deploy`.
     *
     * Optional: unset, every other Prisma command still works.
     */
    ...(process.env.SHADOW_DATABASE_URL
      ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL }
      : {}),
  },
});
