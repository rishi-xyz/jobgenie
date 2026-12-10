import {
  createLoader,
  parseAsArrayOf,
  parseAsBoolean,
  parseAsInteger,
  parseAsString,
  parseAsStringLiteral,
} from "nuqs/server";

import { EmploymentType, JobSource, WorkMode } from "@/generated/prisma/enums";

/**
 * The /jobs URL state, defined once.
 *
 * The same parser map is read on the server (`loadJobSearchParams` in the page)
 * and written on the client (`useQueryStates` in the filter bar), which is the
 * only way the two stay in agreement: a filter the client can set but the page
 * cannot parse is a filter that silently does nothing.
 *
 * The URL is the source of truth here rather than component state, so a
 * filtered search is a link — shareable, bookmarkable, and intact after a
 * refresh or a visit to a posting and back.
 *
 * `JOB_SORTS` lives here rather than beside the query that consumes it: the
 * filter bar and the pagination are client components, and importing them from
 * `@/server/jobs/query` pulled its `server-only` guard — and with it Prisma —
 * into the browser bundle, which fails the build outright.
 */

/** Sorting by relevance is only meaningful with a query to be relevant to. */
export const JOB_SORTS = ["match", "recent", "salary", "relevance"] as const;
export type JobSort = (typeof JOB_SORTS)[number];

const SOURCE_VALUES = Object.values(JobSource);
const EMPLOYMENT_VALUES = Object.values(EmploymentType);
const WORK_MODE_VALUES = Object.values(WorkMode);

export const jobSearchParams = {
  q: parseAsString.withDefault(""),
  sort: parseAsStringLiteral(JOB_SORTS).withDefault("match"),
  remote: parseAsBoolean.withDefault(false),
  /**
   * Parsed against the enum, so a hand-edited `?source=DROP+TABLE` is dropped
   * at the boundary rather than reaching a query. The SQL is parameterised
   * either way, but a 400-shaped URL should not produce an empty list people
   * then report as a bug.
   */
  source: parseAsArrayOf(parseAsStringLiteral(SOURCE_VALUES)).withDefault([]),
  type: parseAsArrayOf(parseAsStringLiteral(EMPLOYMENT_VALUES)).withDefault([]),
  mode: parseAsArrayOf(parseAsStringLiteral(WORK_MODE_VALUES)).withDefault([]),
  tag: parseAsArrayOf(parseAsString).withDefault([]),
  salary: parseAsInteger,
  within: parseAsInteger,
  score: parseAsInteger,
  saved: parseAsBoolean.withDefault(false),
  page: parseAsInteger.withDefault(1),
};

export const loadJobSearchParams = createLoader(jobSearchParams);

export type JobSearchParams = {
  q: string;
  sort: (typeof JOB_SORTS)[number];
  remote: boolean;
  source: JobSource[];
  type: EmploymentType[];
  mode: WorkMode[];
  tag: string[];
  salary: number | null;
  within: number | null;
  score: number | null;
  saved: boolean;
  page: number;
};

/** True when anything but the sort and the page is set. */
export function hasActiveFilters(params: JobSearchParams): boolean {
  return Boolean(
    params.q ||
    params.remote ||
    params.source.length ||
    params.type.length ||
    params.mode.length ||
    params.tag.length ||
    params.salary ||
    params.within ||
    params.score ||
    params.saved,
  );
}
