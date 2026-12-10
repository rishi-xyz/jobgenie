import type { EmploymentType, WorkMode } from "@/generated/prisma/enums";

/**
 * Formatting a posting for display.
 *
 * Plain functions in `lib` rather than methods on the query result, because
 * both the server-rendered card and the client-side filter bar need them.
 */

const EMPLOYMENT_LABELS: Record<EmploymentType, string> = {
  FULL_TIME: "Full-time",
  PART_TIME: "Part-time",
  CONTRACT: "Contract",
  FREELANCE: "Freelance",
  INTERNSHIP: "Internship",
  TEMPORARY: "Temporary",
  OTHER: "Other",
};

const WORK_MODE_LABELS: Record<WorkMode, string> = {
  REMOTE: "Remote",
  HYBRID: "Hybrid",
  ONSITE: "On-site",
};

export function formatEmploymentType(type: EmploymentType): string {
  return EMPLOYMENT_LABELS[type];
}

export function formatWorkMode(mode: WorkMode): string {
  return WORK_MODE_LABELS[mode];
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  CHF: "CHF ",
  INR: "₹",
  CAD: "CA$",
  AUD: "A$",
};

function thousands(value: number): string {
  // Salaries are annual and always five or six figures, so "k" is unambiguous
  // and keeps a card from being half taken up by a pay range.
  return value >= 1_000 ? `${Math.round(value / 1_000)}k` : String(value);
}

/**
 * A posting's pay, or null when it did not publish one.
 *
 * Null rather than "Salary not specified": two thirds of ingested postings
 * carry no salary, and that sentence repeated down a page of twenty cards is
 * noise that pushes the real content out of view.
 */
export function formatSalary(job: {
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
}): string | null {
  if (job.salaryMin === null && job.salaryMax === null) return null;

  const symbol = job.salaryCurrency
    ? (CURRENCY_SYMBOLS[job.salaryCurrency] ?? `${job.salaryCurrency} `)
    : "";

  if (job.salaryMin !== null && job.salaryMax !== null && job.salaryMin !== job.salaryMax) {
    return `${symbol}${thousands(job.salaryMin)}–${thousands(job.salaryMax)}`;
  }

  const single = job.salaryMax ?? job.salaryMin!;
  // "from" and "up to" are not interchangeable, and the feeds send both halves
  // separately: Remote OK sends a floor, Remotive often only a ceiling.
  return job.salaryMin !== null
    ? `from ${symbol}${thousands(single)}`
    : `up to ${symbol}${thousands(single)}`;
}
