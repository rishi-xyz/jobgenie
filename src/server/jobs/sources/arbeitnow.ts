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
  type NormalizedJob,
} from "@/server/jobs/normalize";
import { fetchJson, type FetchedPage, type JobSourceAdapter } from "@/server/jobs/sources/types";

/**
 * Arbeitnow — a free, keyless job board API, mostly Germany and the EU.
 *
 * Its terms: "This is a free public API for jobs, please do not abuse. I would
 * appreciate linking back to the site." So: a credit link, an honest interval,
 * and a page cap.
 *
 * Two quirks worth knowing. `created_at` is Unix **seconds**, not an ISO
 * string. And `job_types` is German — `unbefristeter arbeitsvertrag`,
 * `hilfstätigkeit / student` — which is why `mapEmploymentType` reads German
 * as well as English.
 */

const ENDPOINT = "https://www.arbeitnow.com/api/job-board-api";

const jobSchema = z.object({
  slug: z.string().min(1),
  company_name: z.string().min(1),
  title: z.string().min(1),
  description: z.string().nullish(),
  remote: z.boolean().nullish(),
  url: z.string().url(),
  tags: z.array(z.string()).nullish(),
  job_types: z.array(z.string()).nullish(),
  location: z.string().nullish(),
  created_at: z.union([z.number(), z.string()]).nullish(),
});

const pageSchema = z.object({
  data: z.array(z.unknown()),
  links: z.object({ next: z.string().nullish() }).nullish(),
});

export function normaliseArbeitnowJob(input: unknown): NormalizedJob | null {
  const parsed = jobSchema.safeParse(input);
  if (!parsed.success) return null;

  const job = parsed.data;
  const descriptionText = htmlToText(job.description);
  const tags = cleanTags(job.tags ?? []);
  const isRemote = isRemoteFrom({ flag: job.remote ?? false, location: job.location, tags });

  return {
    source: "ARBEITNOW",
    sourceId: job.slug,
    url: job.url,
    applyUrl: job.url,
    title: cap(job.title.trim(), 300),
    company: cap(job.company_name.trim(), 200),
    companyLogo: null,
    location: job.location?.trim() ? cap(job.location.trim(), 200) : null,
    isRemote,
    workMode: inferWorkMode({ isRemote, location: job.location, text: tags.join(" ") }),
    employmentType: mapEmploymentType([...(job.job_types ?? []), ...tags]),
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    tags,
    descriptionHtml: job.description ?? null,
    descriptionText,
    publishedAt: parseDate(job.created_at ?? null),
    fingerprint: fingerprint({
      company: job.company_name,
      title: job.title,
      location: job.location,
    }),
  };
}

export function parseArbeitnowPage(payload: unknown): FetchedPage {
  const page = pageSchema.safeParse(payload);
  if (!page.success) return { jobs: [], skipped: 0, nextCursor: null };

  const jobs: NormalizedJob[] = [];
  let skipped = 0;

  for (const item of page.data.data) {
    const job = normaliseArbeitnowJob(item);
    if (job) jobs.push(job);
    else skipped++;
  }

  return { jobs, skipped, nextCursor: page.data.links?.next ?? null };
}

export const arbeitnow: JobSourceAdapter = {
  source: "ARBEITNOW",
  attribution: {
    name: "Arbeitnow",
    url: "https://www.arbeitnow.com",
    requiresFollowedLink: false,
    applyMustUseSourceUrl: false,
    notice: "Listing from Arbeitnow",
  },
  // "Please do not abuse": the feed is refreshed hourly, so hourly is enough.
  minIntervalMs: 60 * 60 * 1_000,
  // 300 jobs a page; two pages is a healthy run without hammering a free API.
  maxPages: 2,
  retentionDays: 30,

  async fetchPage({ cursor, signal }) {
    const payload = await fetchJson("ARBEITNOW", cursor ?? `${ENDPOINT}?page=1`, signal);
    return parseArbeitnowPage(payload);
  },
};
