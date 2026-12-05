/**
 * The single definition of an IndustryInsight key.
 *
 * There were three copies of this logic and they did not agree:
 *
 *   prisma/seed.ts          s.replace(/[^a-z0-9]+/g, "-")   <- correct
 *   src/actions/user.ts     s.replace(/ /g, "-")            <- kept punctuation
 *   src/actions/dashboard.ts  s.replace(/ /g, "-")          <- kept punctuation
 *
 * Every sub-industry containing punctuation therefore got a different slug
 * depending on which file wrote it. "Artificial Intelligence/Machine Learning"
 * became `tech-artificial-intelligence/machine-learning` from onboarding but
 * `tech-artificial-intelligence-machine-learning` from the seed, so the FK
 * lookup missed, the user saw no insights, and the dashboard regenerated a
 * fresh insight row under the mismatched slug on every visit. The same applied
 * to "Internet & Web Services", "IoT (Internet of Things)" and
 * "Virtual/Augmented Reality", among others.
 *
 * Importing this from one place is what stops that from drifting apart again.
 */

/** Lowercases and collapses every run of non-alphanumerics to a single dash. */
export function slugifySegment(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Builds `"{industry}-{subIndustry}"`, the IndustryInsight primary key.
 * Returns null when either half is missing or slugifies to nothing, so callers
 * never produce a trailing-dash key like `"tech-"`.
 */
export function buildIndustrySlug(
  industry: string | null | undefined,
  subIndustry: string | null | undefined,
): string | null {
  if (!industry || !subIndustry) return null;

  const base = slugifySegment(industry);
  const sub = slugifySegment(subIndustry);
  if (!base || !sub) return null;

  return `${base}-${sub}`;
}
