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
 * Remote OK — remote listings, keyless.
 *
 * Its terms are the one case where ingestion imposes a hard obligation on the
 * UI, quoted from the live feed: "Please link back (with follow, and without
 * nofollow!) to the URL on Remote OK and mention Remote OK as a source, so we
 * get traffic back from your site. If you do not we'll have to suspend API
 * access." It also forbids using their logo without written permission.
 *
 * So: `requiresFollowedLink: true`, and `companyLogo` is deliberately left
 * null for this source even though the field exists in the payload — the
 * employer logos it serves are hosted by Remote OK and come with that
 * trademark condition attached.
 *
 * The response is an **array whose first element is the legal notice**, not a
 * job. Treating it as one is the classic bug with this feed: it has no
 * `position`, so it would be either skipped silently or stored as a nameless
 * posting. It is dropped explicitly.
 */

const ENDPOINT = "https://remoteok.com/api";

const jobSchema = z.object({
  id: z.union([z.number(), z.string()]),
  slug: z.string().nullish(),
  position: z.string().min(1),
  company: z.string().min(1),
  tags: z.array(z.string()).nullish(),
  description: z.string().nullish(),
  location: z.string().nullish(),
  url: z.string().url(),
  apply_url: z.string().url().nullish(),
  salary_min: z.union([z.number(), z.string()]).nullish(),
  salary_max: z.union([z.number(), z.string()]).nullish(),
  epoch: z.number().nullish(),
  date: z.string().nullish(),
});

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number.parseFloat(value);
  // The feed sends 0 for "not stated", which would render as a $0 salary.
  return Number.isFinite(parsed) ? positiveOrNull(parsed) : null;
}

export function normaliseRemoteOkJob(input: unknown): NormalizedJob | null {
  const parsed = jobSchema.safeParse(input);
  if (!parsed.success) return null;

  const job = parsed.data;
  const descriptionText = htmlToText(job.description);
  const tags = cleanTags(job.tags ?? []);
  const location = job.location?.trim() || null;
  const isRemote = isRemoteFrom({ flag: true, location, tags });

  return {
    source: "REMOTEOK",
    sourceId: String(job.id),
    url: job.url,
    applyUrl: job.apply_url ?? job.url,
    title: cap(job.position.trim(), 300),
    company: cap(job.company.trim(), 200),
    // Their logo is a registered trademark and the terms require written
    // permission, so it is not stored.
    companyLogo: null,
    location: location ? cap(location, 200) : null,
    isRemote,
    workMode: inferWorkMode({ isRemote, location, text: descriptionText }),
    employmentType: mapEmploymentType(tags),
    salaryMin: toNumber(job.salary_min),
    salaryMax: toNumber(job.salary_max),
    // The feed quotes salaries in USD without saying so.
    salaryCurrency: toNumber(job.salary_min) || toNumber(job.salary_max) ? "USD" : null,
    tags,
    descriptionHtml: job.description ?? null,
    descriptionText,
    publishedAt: parseDate(job.epoch ?? job.date ?? null),
    fingerprint: fingerprint({ company: job.company, title: job.position, location }),
  };
}

export function parseRemoteOkPage(payload: unknown): FetchedPage {
  if (!Array.isArray(payload)) return { jobs: [], skipped: 0, nextCursor: null };

  const jobs: NormalizedJob[] = [];
  let skipped = 0;

  for (const item of payload) {
    // The legal notice: an object with `legal`/`last_updated` and no position.
    if (item && typeof item === "object" && "legal" in item) continue;

    const job = normaliseRemoteOkJob(item);
    if (job) jobs.push(job);
    else skipped++;
  }

  return { jobs, skipped, nextCursor: null };
}

export const remoteok: JobSourceAdapter = {
  source: "REMOTEOK",
  attribution: {
    name: "Remote OK",
    url: "https://remoteok.com",
    requiresFollowedLink: true,
    applyMustUseSourceUrl: true,
    notice: "Listing from Remote OK",
  },
  minIntervalMs: 6 * 60 * 60 * 1_000,
  maxPages: 1,
  retentionDays: 30,

  async fetchPage({ signal }) {
    return parseRemoteOkPage(await fetchJson("REMOTEOK", ENDPOINT, signal));
  },
};
