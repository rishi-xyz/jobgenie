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
  parseSalary,
  type NormalizedJob,
} from "@/server/jobs/normalize";
import { fetchJson, type FetchedPage, type JobSourceAdapter } from "@/server/jobs/sources/types";

/**
 * Remotive — remote-only listings, keyless.
 *
 * Its legal notice is the strictest of the four and is quoted here because the
 * constraints it imposes are implemented, not just noted:
 *
 *  - "Please link back to the URL found on Remotive AND mention Remotive as a
 *    source… If you don't do that, we'll terminate your API access."
 *  - "Jobs displayed are delayed by 24 hours" — their side, not ours; no delay
 *    to implement, but it explains why a posting here can look stale.
 *  - "you only need to GET Remotive job data… a couple of times a day (we
 *    advise max. 4 times a day). Note that excessive requests will be blocked."
 *    Hence a six-hour minimum interval, enforced by the ingester.
 *  - "Please do not submit Remotive jobs to third Party websites" — we display
 *    them in-app and link back; nothing is re-syndicated.
 *
 * The feed has no pagination: `?limit=N` returns the newest N in one call.
 */

const ENDPOINT = "https://remotive.com/api/remote-jobs";
const LIMIT = 200;

const jobSchema = z.object({
  id: z.union([z.number(), z.string()]),
  url: z.string().url(),
  title: z.string().min(1),
  company_name: z.string().min(1),
  company_logo: z.string().nullish(),
  category: z.string().nullish(),
  tags: z.array(z.string()).nullish(),
  job_type: z.string().nullish(),
  publication_date: z.string().nullish(),
  candidate_required_location: z.string().nullish(),
  salary: z.string().nullish(),
  description: z.string().nullish(),
});

const pageSchema = z.object({ jobs: z.array(z.unknown()) });

export function normaliseRemotiveJob(input: unknown): NormalizedJob | null {
  const parsed = jobSchema.safeParse(input);
  if (!parsed.success) return null;

  const job = parsed.data;
  const descriptionText = htmlToText(job.description);
  const tags = cleanTags([job.category, ...(job.tags ?? [])]);
  const location = job.candidate_required_location?.trim() || null;
  // Remotive lists remote work exclusively, so the flag is a fact about the
  // source rather than something to infer from the text.
  const isRemote = isRemoteFrom({ flag: true, location, tags });
  const salary = parseSalary(job.salary);

  return {
    source: "REMOTIVE",
    sourceId: String(job.id),
    url: job.url,
    applyUrl: job.url,
    title: cap(job.title.trim(), 300),
    company: cap(job.company_name.trim(), 200),
    companyLogo: job.company_logo?.trim() || null,
    location: location ? cap(location, 200) : null,
    isRemote,
    workMode: inferWorkMode({ isRemote, location, text: descriptionText }),
    employmentType: mapEmploymentType([job.job_type, ...tags]),
    salaryMin: salary.min,
    salaryMax: salary.max,
    salaryCurrency: salary.currency,
    tags,
    descriptionHtml: job.description ?? null,
    descriptionText,
    publishedAt: parseDate(job.publication_date ?? null),
    fingerprint: fingerprint({ company: job.company_name, title: job.title, location }),
  };
}

export function parseRemotivePage(payload: unknown): FetchedPage {
  const page = pageSchema.safeParse(payload);
  if (!page.success) return { jobs: [], skipped: 0, nextCursor: null };

  const jobs: NormalizedJob[] = [];
  let skipped = 0;

  for (const item of page.data.jobs) {
    const job = normaliseRemotiveJob(item);
    if (job) jobs.push(job);
    else skipped++;
  }

  // One call returns everything; there is no second page to ask for.
  return { jobs, skipped, nextCursor: null };
}

export const remotive: JobSourceAdapter = {
  source: "REMOTIVE",
  attribution: {
    name: "Remotive",
    url: "https://remotive.com",
    requiresFollowedLink: true,
    applyMustUseSourceUrl: true,
    notice: "Listing from Remotive",
  },
  // Their own advice: at most four calls a day.
  minIntervalMs: 6 * 60 * 60 * 1_000,
  maxPages: 1,
  retentionDays: 30,

  async fetchPage({ signal }) {
    const payload = await fetchJson("REMOTIVE", `${ENDPOINT}?limit=${LIMIT}`, signal);
    return parseRemotivePage(payload);
  },
};
