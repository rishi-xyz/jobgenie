import { z } from "zod";

import {
  cap,
  cleanTags,
  fingerprint,
  htmlToText,
  inferWorkMode,
  isRemoteFrom,
  mapEmploymentType,
  parseDate,
  positiveOrNull,
  type NormalizedJob,
} from "@/server/jobs/normalize";
import { fetchJson, type FetchedPage, type JobSourceAdapter } from "@/server/jobs/sources/types";

/**
 * Jobicy — remote listings, keyless.
 *
 * Two things the live feed tells you that the documentation does not.
 *
 * **The v2 endpoint is legacy.** `/api/v2/remote-jobs` answers with a
 * `migrationNotice` pointing at the unified `/api/jobs`, which is what this
 * adapter calls. The response shape is otherwise the same.
 *
 * **Pagination is a cursor**, not a page number: the envelope carries
 * `nextCursor` and `hasMore`, and `count` is capped around 100 per call.
 *
 * Its terms, from the feed's own `friendlyNotice`: "Please ensure Jobicy is
 * clearly credited with a direct link to the source, and all application
 * buttons redirect to the original job URL provided in this feed." The second
 * half is why `applyMustUseSourceUrl` is on the adapter — it is a UI
 * obligation, so it has to be visible to the UI.
 *
 * Its arrays are where it differs most: `jobIndustry` and `jobType` are lists
 * where the other feeds send scalars.
 */

const ENDPOINT = "https://jobicy.com/api/jobs";
const COUNT = 100;

const jobSchema = z.object({
  id: z.union([z.number(), z.string()]),
  url: z.string().url(),
  jobSlug: z.string().nullish(),
  jobTitle: z.string().min(1),
  companyName: z.string().min(1),
  companyLogo: z.string().nullish(),
  jobIndustry: z.union([z.array(z.string()), z.string()]).nullish(),
  jobType: z.union([z.array(z.string()), z.string()]).nullish(),
  jobGeo: z.string().nullish(),
  jobLevel: z.string().nullish(),
  jobExcerpt: z.string().nullish(),
  jobDescription: z.string().nullish(),
  pubDate: z.string().nullish(),
  annualSalaryMin: z.union([z.number(), z.string()]).nullish(),
  annualSalaryMax: z.union([z.number(), z.string()]).nullish(),
  salaryCurrency: z.string().nullish(),
});

const pageSchema = z.object({
  jobs: z.array(z.unknown()),
  nextCursor: z.string().nullish(),
  hasMore: z.boolean().nullish(),
});

/** `["Full-Time"]` or `"Full-Time"` — the feed sends both shapes. */
function toList(value: string[] | string | null | undefined): string[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed =
    typeof value === "number" ? value : Number.parseFloat(value.replace(/[^\d.]/g, ""));
  return Number.isFinite(parsed) ? positiveOrNull(parsed) : null;
}

export function normaliseJobicyJob(input: unknown): NormalizedJob | null {
  const parsed = jobSchema.safeParse(input);
  if (!parsed.success) return null;

  const job = parsed.data;
  // jobDescription is the full HTML; jobExcerpt is a truncated copy ending in
  // an HTML entity, so it is only a fallback.
  const descriptionText = htmlToText(job.jobDescription) ?? htmlToText(job.jobExcerpt);
  const tags = cleanTags([...toList(job.jobIndustry), ...toList(job.jobType), job.jobLevel]);
  const location = job.jobGeo?.trim() || null;
  const isRemote = isRemoteFrom({ flag: true, location, tags });

  return {
    source: "JOBICY",
    sourceId: String(job.id),
    url: job.url,
    // Their terms require the apply button to point at this URL.
    applyUrl: job.url,
    title: cap(job.jobTitle.trim(), 300),
    company: cap(job.companyName.trim(), 200),
    companyLogo: job.companyLogo?.trim() || null,
    location: location ? cap(location, 200) : null,
    isRemote,
    workMode: inferWorkMode({ isRemote, location, text: descriptionText }),
    employmentType: mapEmploymentType(toList(job.jobType)),
    salaryMin: toNumber(job.annualSalaryMin),
    salaryMax: toNumber(job.annualSalaryMax),
    salaryCurrency: job.salaryCurrency?.trim().slice(0, 3).toUpperCase() || null,
    tags,
    descriptionHtml: job.jobDescription ?? null,
    descriptionText,
    publishedAt: parseDate(job.pubDate ?? null),
    fingerprint: fingerprint({ company: job.companyName, title: job.jobTitle, location }),
  };
}

export function parseJobicyPage(payload: unknown): FetchedPage {
  const page = pageSchema.safeParse(payload);
  if (!page.success) return { jobs: [], skipped: 0, nextCursor: null };

  const jobs: NormalizedJob[] = [];
  let skipped = 0;

  for (const item of page.data.jobs) {
    const job = normaliseJobicyJob(item);
    if (job) jobs.push(job);
    else skipped++;
  }

  return {
    jobs,
    skipped,
    nextCursor: page.data.hasMore ? (page.data.nextCursor ?? null) : null,
  };
}

export const jobicy: JobSourceAdapter = {
  source: "JOBICY",
  attribution: {
    name: "Jobicy",
    url: "https://jobicy.com",
    requiresFollowedLink: true,
    applyMustUseSourceUrl: true,
    notice: "Listing from Jobicy",
  },
  minIntervalMs: 3 * 60 * 60 * 1_000,
  maxPages: 2,
  // The feed itself only exposes roughly the last week; keeping its postings
  // for a month would mean serving listings the source no longer shows.
  retentionDays: 7,

  async fetchPage({ cursor, signal }) {
    const url = new URL(ENDPOINT);
    url.searchParams.set("count", String(COUNT));
    if (cursor) url.searchParams.set("cursor", cursor);

    return parseJobicyPage(await fetchJson("JOBICY", url.toString(), signal));
  },
};
