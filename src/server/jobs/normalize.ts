import { createHash } from "node:crypto";

import { convert } from "html-to-text";

import type { EmploymentType, JobSource, WorkMode } from "@/generated/prisma/enums";

/**
 * Turning four feeds into one `Job` shape.
 *
 * Every field here is a decision about data nobody controls. The feeds
 * disagree on everything: Arbeitnow sends a Unix epoch and German job types,
 * Remotive sends an ISO string without a timezone and a free-text salary
 * ("$20k -$35k"), Jobicy sends arrays where the others send scalars, RemoteOK
 * sends `salary_min: 0` to mean "not stated". Normalising in one place is what
 * keeps that out of the rest of the product.
 *
 * Nothing here is allowed to throw on bad input. A single malformed posting
 * must be skippable, not fatal to a run of 1,200.
 */

/** The shared shape every source normalises into, minus the id. */
export type NormalizedJob = {
  source: JobSource;
  sourceId: string;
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
  descriptionHtml: string | null;
  descriptionText: string | null;
  publishedAt: Date | null;
  fingerprint: string;
};

/**
 * Plain text for full-text search and chunking.
 *
 * Feed descriptions are HTML written by whoever posted the job: nested lists,
 * stray `<div>`s, tracking pixels, the occasional `<script>`. The text form is
 * what the `tsvector` column and the chunker see, so links are flattened to
 * their text (a bare URL in the index matches nothing a user types) and images
 * are dropped entirely.
 */
export function htmlToText(html: string | null | undefined): string | null {
  if (!html?.trim()) return null;

  let text = convertHtml(html);

  /**
   * Some Arbeitnow postings arrive **entity-escaped**: the description holds
   * `&lt;div class=&quot;…&quot;&gt;` rather than real tags, because the
   * employer pasted escaped markup into the form. One conversion decodes the
   * entities and hands back a string full of literal `<div>` text, which would
   * then be indexed and chunked as if the tags were prose. A second pass over
   * a result that still looks like markup fixes it; one extra pass is enough,
   * and `looksLikeHtml` keeps it from running on ordinary text that merely
   * mentions a tag.
   */
  if (looksLikeHtml(text)) text = convertHtml(text);

  text = text.replace(/\n{3,}/g, "\n\n").trim();
  return text || null;
}

function looksLikeHtml(text: string): boolean {
  return /<\/?(p|div|br|ul|ol|li|strong|em|b|i|span|h[1-6]|a|table|tr|td)\b[^>]*>/i.test(text);
}

function convertHtml(html: string): string {
  return convert(html, {
    wordwrap: false,
    selectors: [
      // Keep the anchor's text, drop the href: "Apply here (https://…)" is
      // noise in a search index.
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
      { selector: "script", format: "skip" },
      { selector: "style", format: "skip" },
      // Markdown-ish bullets, so the chunker's block parser sees list items.
      { selector: "ul", options: { itemPrefix: "- " } },
    ],
  });
}

/**
 * Deduplicates the same posting across boards.
 *
 * The same job appears on Arbeitnow and Jobicy with different ids, different
 * HTML and a differently-worded location, so the only stable identity is the
 * triple (company, title, location) — normalised hard, because "Acme Corp."
 * and "acme corp" are the same employer, and `Senior Engineer (m/w/d)` is the
 * same role as `Senior Engineer`.
 */
export function fingerprint(input: {
  company: string;
  title: string;
  location?: string | null;
}): string {
  const parts = [
    normaliseCompany(input.company),
    normaliseTitle(input.title),
    normaliseLocation(input.location),
  ];
  return createHash("sha256").update(parts.join("|")).digest("hex");
}

/** Company suffixes carry no identity: "Acme GmbH" and "Acme" are one employer. */
const COMPANY_SUFFIXES =
  /\b(gmbh|mbh|ag|ug|kg|ohg|se|bv|nv|sa|sas|srl|spa|ltd|limited|llc|inc|incorporated|corp|corporation|co|company|plc|oy|ab|as|aps|pte|pty|holdings|group|technologies|labs)\b/g;

export function normaliseCompany(company: string): string {
  return collapse(
    stripDiacritics(company)
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[.,'"()]/g, " ")
      .replace(COMPANY_SUFFIXES, " "),
  );
}

export function normaliseTitle(title: string): string {
  return collapse(
    stripDiacritics(title)
      .toLowerCase()
      // German gender markers, which appear on most Arbeitnow postings and on
      // no other feed's version of the same job.
      .replace(/\(\s*[mwfdxa](\s*[/|]\s*[mwfdxa])+\s*\)/g, " ")
      .replace(/\b(m|w|f|d|x)\s*[/|]\s*(m|w|f|d|x)([\s/|]*(m|w|f|d|x))*\b/g, " ")
      .replace(/[.,'"()\[\]]/g, " ")
      .replace(/[–—]/g, "-"),
  );
}

export function normaliseLocation(location: string | null | undefined): string {
  if (!location?.trim()) return "";

  const flat = collapse(
    stripDiacritics(location)
      .toLowerCase()
      .replace(/[.,'"()]/g, " "),
  );
  // Every feed has its own word for "anywhere"; they must not fingerprint as
  // different places.
  if (/^(remote|worldwide|anywhere|global|work from home|wfh)$/.test(flat)) return "remote";
  return flat;
}

function stripDiacritics(value: string): string {
  return value.normalize("NFKD").replace(/[̀-ͯ]/g, "");
}

function collapse(value: string): string {
  return value.replace(/[\s_-]+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Salary
// ---------------------------------------------------------------------------

const CURRENCY_SYMBOLS: Record<string, string> = {
  $: "USD",
  "£": "GBP",
  "€": "EUR",
  "₹": "INR",
  "¥": "JPY",
};

const CURRENCY_CODES = /\b(USD|EUR|GBP|CAD|AUD|CHF|SEK|NOK|DKK|PLN|INR|JPY|BRL|MXN|SGD)\b/i;

export type Salary = { min: number | null; max: number | null; currency: string | null };

/**
 * Parses the free-text salary Remotive and RemoteOK supply.
 *
 * Real examples from the feeds: `"$20k -$35k"`, `"€60.000 - €80.000"`,
 * `"$120,000 - $150,000 per year"`, `"Up to £90k"`, `""`. Anything that does
 * not yield a number is dropped rather than guessed: a wrong salary on a job
 * card is worse than no salary.
 */
export function parseSalary(input: string | null | undefined): Salary {
  const empty: Salary = { min: null, max: null, currency: null };
  if (!input?.trim()) return empty;

  const text = input.replace(/ /g, " ");
  const currency =
    text.match(CURRENCY_CODES)?.[1]?.toUpperCase() ??
    CURRENCY_SYMBOLS[Object.keys(CURRENCY_SYMBOLS).find((symbol) => text.includes(symbol)) ?? ""] ??
    null;

  /**
   * Numbers with an optional `k`. Both `,` and `.` can be a thousands
   * separator depending on locale — `€60.000` is sixty thousand euro, not
   * sixty — so separators are stripped and a decimal tail is only honoured
   * when it has one or two digits and no `k` suffix.
   */
  const amounts: number[] = [];
  for (const match of text.matchAll(/(\d[\d.,]*)\s*([kK])?\b/g)) {
    const raw = match[1];
    const hasK = Boolean(match[2]);

    const decimal = raw.match(/[.,](\d{1,2})$/);
    const integerPart = decimal ? raw.slice(0, -decimal[0].length) : raw;
    const digits = integerPart.replace(/[.,]/g, "");
    if (!digits) continue;

    let value = Number.parseInt(digits, 10);
    if (Number.isNaN(value)) continue;
    if (decimal && !hasK) value += Number(`0.${decimal[1]}`);
    if (hasK) value *= 1_000;

    /**
     * A plain four-digit number is far more often a year than a salary —
     * "Posted 2026", "since 1998" — so a figure below 10,000 only counts when
     * the text carried a currency or the number itself carried a `k`. A wrong
     * salary on a job card is worse than no salary.
     */
    if (value > 10_000_000) continue;
    if (value < 10_000 && !hasK && !currency) continue;
    if (value < 1_000) continue;
    amounts.push(Math.round(value));
  }

  if (amounts.length === 0) return { ...empty, currency };
  if (amounts.length === 1) {
    // "Up to £90k" is a maximum; "from $80,000" is a minimum.
    const isMax = /\b(up to|max(imum)?|under|below)\b/i.test(text);
    return isMax
      ? { min: null, max: amounts[0], currency }
      : { min: amounts[0], max: null, currency };
  }

  return { min: Math.min(...amounts), max: Math.max(...amounts), currency };
}

/** RemoteOK sends 0 for "not stated", which would render as a $0 salary. */
export function positiveOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && value > 0 ? Math.round(value) : null;
}

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

const EMPLOYMENT_PATTERNS: [RegExp, EmploymentType][] = [
  [/\b(intern|internship|praktikum|werkstudent|student|trainee)\b/i, "INTERNSHIP"],
  // `\bfreelanc\b` would never match "freelance": the stem's last letter and
  // the next are both word characters, so there is no boundary between them.
  [/\b(freelanc\w*|contractor)\b/i, "FREELANCE"],
  [/\b(contract|befristet|fixed[\s-]?term)\b/i, "CONTRACT"],
  [/\b(part[\s-]?time|teilzeit)\b/i, "PART_TIME"],
  [/\b(temp|temporary|seasonal|aushilfe)\b/i, "TEMPORARY"],
  [/\b(full[\s-]?time|vollzeit|permanent|unbefristet)\b/i, "FULL_TIME"],
];

/**
 * Maps whatever the feed calls an employment type.
 *
 * Order matters: a German posting tagged both `unbefristeter arbeitsvertrag`
 * and `hilfstätigkeit / student` is a working-student role, so internship is
 * tested before full-time.
 */
export function mapEmploymentType(values: (string | null | undefined)[]): EmploymentType | null {
  const haystack = values.filter(Boolean).join(" ");
  if (!haystack.trim()) return null;

  for (const [pattern, type] of EMPLOYMENT_PATTERNS) {
    if (pattern.test(haystack)) return type;
  }
  return "OTHER";
}

/**
 * Work mode from whatever evidence the feed offers.
 *
 * A remote flag is trusted; otherwise the location and tags are read, and
 * "hybrid" is only claimed when the posting says so. Unknown stays null — the
 * old code's habit of defaulting to a value it had not been told is how
 * `demandLevel` ended up seeded with the string "0".
 */
export function inferWorkMode(input: {
  isRemote?: boolean;
  location?: string | null;
  text?: string | null;
}): WorkMode | null {
  const haystack = [input.location, input.text].filter(Boolean).join(" ");

  if (/\bhybrid\b/i.test(haystack)) return "HYBRID";
  if (input.isRemote) return "REMOTE";
  if (
    /\b(fully remote|100% remote|remote only|work from home|worldwide|anywhere)\b/i.test(haystack)
  )
    return "REMOTE";
  if (/\b(on[\s-]?site|in[\s-]?office|vor ort)\b/i.test(haystack)) return "ONSITE";
  return null;
}

export function isRemoteFrom(input: {
  flag?: boolean;
  location?: string | null;
  tags?: string[];
}): boolean {
  if (input.flag) return true;
  const haystack = [input.location, ...(input.tags ?? [])].filter(Boolean).join(" ");
  return /\b(remote|worldwide|anywhere|work from home|wfh)\b/i.test(haystack);
}

/** Tags, cleaned: trimmed, de-duplicated case-insensitively, capped. */
export function cleanTags(values: (string | null | undefined)[], limit = 15): string[] {
  const seen = new Map<string, string>();

  for (const value of values) {
    const tag = value?.trim();
    if (!tag || tag.length > 40) continue;
    const key = tag.toLowerCase();
    if (!seen.has(key)) seen.set(key, tag);
    if (seen.size >= limit) break;
  }

  return [...seen.values()];
}

/** Dates: epoch seconds, epoch millis, or an ISO string, from three feeds. */
export function parseDate(value: string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;

  if (typeof value === "number") {
    // Epoch seconds until some time in the year 33658; anything larger is ms.
    const date = new Date(value > 1e11 ? value : value * 1_000);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  /**
   * Remotive sends `2026-12-02T20:02:27` with no timezone, which JavaScript
   * reads as local time. The feeds are all UTC, and a server in a different
   * zone would otherwise shift every publication date by hours — enough to
   * cross a day boundary and break a "posted today" filter.
   */
  const assumedUtc = /^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(value) ? `${value}Z` : value;
  const date = new Date(assumedUtc);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Keeps a column inside its width rather than letting Postgres reject the row. */
export function cap(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}
