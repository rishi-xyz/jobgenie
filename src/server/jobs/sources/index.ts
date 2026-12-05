import type { JobSource } from "@/generated/prisma/enums";

import { arbeitnow } from "@/server/jobs/sources/arbeitnow";
import { jobicy } from "@/server/jobs/sources/jobicy";
import { remoteok } from "@/server/jobs/sources/remoteok";
import { remotive } from "@/server/jobs/sources/remotive";
import type { JobSourceAdapter } from "@/server/jobs/sources/types";

/**
 * The feed registry.
 *
 * `MANUAL` is a `JobSource` too — a job the user typed into the tracker
 * themselves (task 5.4) — and deliberately has no adapter: there is nothing to
 * fetch, and ingestion must never prune or overwrite a row a person entered by
 * hand.
 */
export const JOB_SOURCES: JobSourceAdapter[] = [arbeitnow, remotive, jobicy, remoteok];

export const JOB_SOURCE_BY_NAME: Partial<Record<JobSource, JobSourceAdapter>> = Object.fromEntries(
  JOB_SOURCES.map((adapter) => [adapter.source, adapter]),
);

/** What a job card must display for its source. Null for MANUAL. */
export function attributionFor(source: JobSource) {
  return JOB_SOURCE_BY_NAME[source]?.attribution ?? null;
}

export { arbeitnow, jobicy, remoteok, remotive };
export type { JobSourceAdapter };
