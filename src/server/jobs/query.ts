import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type {
  ApplicationStage,
  EmploymentType,
  JobSource,
  WorkMode,
} from "@/generated/prisma/enums";
import { client } from "@/lib/prisma";
import type { JobSort } from "@/lib/job-search-params";
import type { MatchReason } from "@/server/jobs/match";

/**
 * Reading the job board.
 *
 * Raw SQL rather than Prisma's query builder for one reason: `job.searchVector`
 * is a generated `tsvector` column, which Prisma can neither select nor filter
 * on, and full-text search is the whole point of a job list. Once the search
 * leg is raw, keeping the filters, the match join and the ordering in the same
 * statement is what makes "best matches first, 20 at a time" a single indexed
 * query instead of a fetch-everything-and-sort-in-JS.
 */

export const PAGE_SIZE = 20;

export type JobFilters = {
  /** Free text, run through `websearch_to_tsquery`. */
  q?: string | null;
  remote?: boolean;
  sources?: JobSource[];
  employmentTypes?: EmploymentType[];
  workModes?: WorkMode[];
  /** Annual, major units, against the posting's ceiling. */
  salaryMin?: number | null;
  tags?: string[];
  /** Only postings published within this many days. */
  postedWithinDays?: number | null;
  /** Only postings scored at least this well for the user. */
  minScore?: number | null;
  /** Only postings the user has saved or applied to. */
  savedOnly?: boolean;
};

export type JobListItem = {
  id: string;
  source: JobSource;
  url: string;
  applyUrl: string | null;
  title: string;
  company: string;
  companyLogo: string | null;
  location: string | null;
  isRemote: boolean;
  workMode: WorkMode | null;
  employmentType: EmploymentType | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  tags: string[];
  publishedAt: Date | null;
  excerpt: string | null;
  /** Null until `matches:compute` has scored this posting for this user. */
  score: number | null;
  reasons: MatchReason[];
  missingSkills: string[];
  /** Set when the posting is already in the user's tracker. */
  applicationId: string | null;
  applicationStage: ApplicationStage | null;
};

export type JobListPage = {
  jobs: JobListItem[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  /** Postings per source, for the filter chips. */
  bySource: { source: JobSource; count: number }[];
};

type Row = Omit<JobListItem, "reasons" | "score"> & {
  reasons: unknown;
  score: number | string | null;
};

function buildWhere(filters: JobFilters): Prisma.Sql {
  const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];

  if (filters.q) {
    /**
     * `websearch_to_tsquery` rather than `to_tsquery`: it accepts what people
     * actually type — quoted phrases, `or`, a leading minus — and, crucially,
     * never throws a syntax error on input like "c++" or "senior (remote)".
     * `to_tsquery` would turn a stray bracket into a 500.
     */
    conditions.push(Prisma.sql`j."searchVector" @@ websearch_to_tsquery('english', ${filters.q})`);
  }

  if (filters.remote) conditions.push(Prisma.sql`j."isRemote"`);

  if (filters.sources?.length) {
    conditions.push(Prisma.sql`j.source::text = ANY(${filters.sources}::text[])`);
  }

  if (filters.employmentTypes?.length) {
    conditions.push(Prisma.sql`j."employmentType"::text = ANY(${filters.employmentTypes}::text[])`);
  }

  if (filters.workModes?.length) {
    conditions.push(Prisma.sql`j."workMode"::text = ANY(${filters.workModes}::text[])`);
  }

  if (filters.salaryMin) {
    // Against the ceiling, falling back to the floor: a posting advertising
    // "from €90k" should pass a €90k filter, and one with no salary at all
    // should not silently disappear from an unfiltered-looking list.
    conditions.push(Prisma.sql`COALESCE(j."salaryMax", j."salaryMin") >= ${filters.salaryMin}`);
  }

  if (filters.tags?.length) {
    // Case-insensitively: the feeds send "React", "react" and "REACT".
    const lowered = filters.tags.map((tag) => tag.toLowerCase());
    conditions.push(
      Prisma.sql`EXISTS (
        SELECT 1 FROM unnest(j.tags) AS tag WHERE lower(tag) = ANY(${lowered}::text[])
      )`,
    );
  }

  if (filters.postedWithinDays) {
    const cutoff = new Date(Date.now() - filters.postedWithinDays * 86_400_000);
    conditions.push(Prisma.sql`COALESCE(j."publishedAt", j."ingestedAt") >= ${cutoff}`);
  }

  if (filters.minScore) {
    conditions.push(Prisma.sql`m.score >= ${filters.minScore}`);
  }

  if (filters.savedOnly) {
    conditions.push(Prisma.sql`a.id IS NOT NULL`);
  }

  return Prisma.join(conditions, " AND ");
}

function buildOrder(sort: JobSort, query: string | null): Prisma.Sql {
  switch (sort) {
    case "relevance":
      /**
       * Falls back to recency with no query to be relevant to: `ts_rank_cd` of
       * an empty tsquery is 0 for every row, so the list would come back in
       * whatever order the planner chose — stable within a page, different on
       * the next one, and impossible for a user to make sense of.
       */
      return query
        ? Prisma.sql`ts_rank_cd(j."searchVector", websearch_to_tsquery('english', ${query})) DESC, COALESCE(j."publishedAt", j."ingestedAt") DESC`
        : Prisma.sql`COALESCE(j."publishedAt", j."ingestedAt") DESC`;
    case "recent":
      return Prisma.sql`COALESCE(j."publishedAt", j."ingestedAt") DESC`;
    case "salary":
      return Prisma.sql`COALESCE(j."salaryMax", j."salaryMin") DESC NULLS LAST, j."publishedAt" DESC NULLS LAST`;
    case "match":
    default:
      /**
       * NULLS LAST matters more than it looks: a posting ingested since the
       * last `matches:compute` has no score, and sorting those first would
       * put the newest, least-understood postings at the top of a list whose
       * entire promise is "best first".
       */
      return Prisma.sql`m.score DESC NULLS LAST, COALESCE(j."publishedAt", j."ingestedAt") DESC`;
  }
}

export async function listJobs(
  userId: string,
  filters: JobFilters = {},
  options: { sort?: JobSort; page?: number; pageSize?: number } = {},
): Promise<JobListPage> {
  const pageSize = Math.min(Math.max(options.pageSize ?? PAGE_SIZE, 1), 100);
  const page = Math.max(options.page ?? 1, 1);
  const sort = options.sort ?? "match";

  const where = buildWhere(filters);
  const order = buildOrder(sort, filters.q ?? null);

  /**
   * The joins are part of the WHERE clause's vocabulary — `minScore` and
   * `savedOnly` filter on them — so they cannot be deferred to a second query,
   * and they are LEFT joins because an unscored, unsaved posting is still a
   * posting the user should see.
   */
  const rows = await client.$queryRaw<Row[]>`
    SELECT j.id,
           j.source,
           j.url,
           j."applyUrl",
           j.title,
           j.company,
           j."companyLogo",
           j.location,
           j."isRemote",
           j."workMode",
           j."employmentType",
           j."salaryMin",
           j."salaryMax",
           j."salaryCurrency",
           j.tags,
           j."publishedAt",
           left(j."descriptionText", 320) AS excerpt,
           m.score,
           COALESCE(m.reasons, '[]'::jsonb) AS reasons,
           COALESCE(m."missingSkills", ARRAY[]::text[]) AS "missingSkills",
           a.id AS "applicationId",
           a.stage AS "applicationStage"
      FROM job j
      LEFT JOIN job_match m ON m."jobId" = j.id AND m."userId" = ${userId}
      LEFT JOIN application a ON a."jobId" = j.id AND a."userId" = ${userId}
     WHERE ${where}
     ORDER BY ${order}
     LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
  `;

  const [counts] = await client.$queryRaw<{ total: bigint }[]>`
    SELECT COUNT(*)::bigint AS total
      FROM job j
      LEFT JOIN job_match m ON m."jobId" = j.id AND m."userId" = ${userId}
      LEFT JOIN application a ON a."jobId" = j.id AND a."userId" = ${userId}
     WHERE ${where}
  `;

  /**
   * Facet counts ignore the source filter itself, so a chip still shows how
   * many postings it would bring back while it is switched off. Everything
   * else in the filter set applies, or the numbers would contradict the list.
   */
  const bySource = await client.$queryRaw<{ source: JobSource; count: bigint }[]>`
    SELECT j.source, COUNT(*)::bigint AS count
      FROM job j
      LEFT JOIN job_match m ON m."jobId" = j.id AND m."userId" = ${userId}
      LEFT JOIN application a ON a."jobId" = j.id AND a."userId" = ${userId}
     WHERE ${buildWhere({ ...filters, sources: undefined })}
     GROUP BY j.source
     ORDER BY count DESC
  `;

  const total = Number(counts?.total ?? 0);

  return {
    jobs: rows.map(toListItem),
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    bySource: bySource.map((row) => ({ source: row.source, count: Number(row.count) })),
  };
}

function toListItem(row: Row): JobListItem {
  return {
    ...row,
    // `score` is a double in Postgres and arrives as a number, but a raw query
    // gives no type guarantee, and `Number(null)` is 0 — which would render an
    // unscored posting as a 0% match.
    score: row.score === null ? null : Number(row.score),
    reasons: Array.isArray(row.reasons) ? (row.reasons as MatchReason[]) : [],
  };
}

export type JobDetail = JobListItem & {
  descriptionText: string | null;
  ingestedAt: Date;
  sourceId: string;
  /** Other postings from the same company, newest first. */
  alsoAtCompany: { id: string; title: string; location: string | null }[];
};

export async function getJobDetail(jobId: string, userId: string): Promise<JobDetail | null> {
  const job = await client.job.findUnique({
    where: { id: jobId },
    include: {
      matches: { where: { userId }, take: 1 },
      applications: { where: { userId }, take: 1, select: { id: true, stage: true } },
    },
  });
  if (!job) return null;

  const [match] = job.matches;
  const [application] = job.applications;

  const alsoAtCompany = await client.job.findMany({
    where: { company: job.company, id: { not: job.id } },
    orderBy: [{ publishedAt: "desc" }, { ingestedAt: "desc" }],
    take: 4,
    select: { id: true, title: true, location: true },
  });

  return {
    id: job.id,
    source: job.source,
    sourceId: job.sourceId,
    url: job.url,
    applyUrl: job.applyUrl,
    title: job.title,
    company: job.company,
    companyLogo: job.companyLogo,
    location: job.location,
    isRemote: job.isRemote,
    workMode: job.workMode,
    employmentType: job.employmentType,
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    salaryCurrency: job.salaryCurrency,
    tags: job.tags,
    publishedAt: job.publishedAt,
    ingestedAt: job.ingestedAt,
    excerpt: job.descriptionText?.slice(0, 320) ?? null,
    /**
     * The plain-text description, never `descriptionHtml`.
     *
     * The HTML in that column came from a job board that got it from an
     * employer's form: it is attacker-controlled markup, and rendering it with
     * `dangerouslySetInnerHTML` would hand any of those parties script
     * execution on a signed-in page. Sanitising it properly is a dependency
     * and a policy decision; the text we already extracted at ingestion is
     * what gets rendered.
     */
    descriptionText: job.descriptionText,
    score: match ? match.score : null,
    reasons: match ? (match.reasons as MatchReason[]) : [],
    missingSkills: match?.missingSkills ?? [],
    applicationId: application?.id ?? null,
    applicationStage: application?.stage ?? null,
    alsoAtCompany,
  };
}

/** The tags most common in the current corpus, for the filter UI. */
export async function popularTags(limit = 24): Promise<{ tag: string; count: number }[]> {
  const rows = await client.$queryRaw<{ tag: string; count: bigint }[]>`
    SELECT lower(tag) AS tag, COUNT(*)::bigint AS count
      FROM job j, unnest(j.tags) AS tag
     WHERE COALESCE(j."publishedAt", j."ingestedAt") >= NOW() - INTERVAL '30 days'
     GROUP BY lower(tag)
     HAVING COUNT(*) > 2
     ORDER BY count DESC
     LIMIT ${limit}
  `;

  return rows.map((row) => ({ tag: row.tag, count: Number(row.count) }));
}
