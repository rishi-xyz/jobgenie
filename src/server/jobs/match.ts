import "server-only";

import type { Seniority, WorkMode } from "@/generated/prisma/enums";

/**
 * Job matching: the scoring itself, with no database and no model.
 *
 * Everything here is a pure function of a candidate profile and a posting, so
 * the weights can be argued with in a test rather than discovered in
 * production. `score.ts`'s counterpart — `compute.ts` — does the I/O.
 *
 * Three rules shape the design.
 *
 * **A missing signal is not a bad signal.** Two thirds of ingested postings
 * carry no salary, and most carry no explicit seniority. Scoring those as zero
 * would rank a perfectly matched job below a worse one that merely published
 * more fields, so an unavailable component is dropped and the remaining weights
 * are renormalised. This is also why the semantic component can be absent
 * entirely: on the free embedding tier a posting may not be indexed yet, and
 * the deterministic signals still produce a usable score.
 *
 * **Every point is explained.** `reasons` is persisted and shown as the "why
 * this job" on the card, so each component reports the points it contributed
 * and a sentence a person can read. A score with no explanation is a number
 * users correctly refuse to trust.
 *
 * **No model call.** Scoring runs over every recent posting for every user;
 * one LLM call per pair would be thousands of calls a day against a 10,000
 * neuron budget. The one learned signal is the embedding similarity, which was
 * already paid for at indexing time.
 */

export type MatchReasonKind = "SEMANTIC" | "SKILLS" | "ROLE" | "SENIORITY" | "LOCATION" | "SALARY";

export type MatchReason = {
  kind: MatchReasonKind;
  /** One readable sentence. Rendered verbatim on the job card. */
  detail: string;
  /** Points this component contributed to the final 0-100 score. */
  weight: number;
};

export type MatchCandidate = {
  skills: string[];
  targetRoles: string[];
  seniority: Seniority | null;
  yearsExperience: number | null;
  location: string | null;
  workMode: WorkMode | null;
  /** Annual, in **minor units** — see `Profile.salaryExpectation`. */
  salaryExpectation: number | null;
  salaryCurrency: string | null;
};

export type MatchJob = {
  id: string;
  title: string;
  company: string;
  tags: string[];
  descriptionText: string | null;
  location: string | null;
  isRemote: boolean;
  workMode: WorkMode | null;
  /** Annual, in **major units** — see `Job.salaryMin`. */
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
};

export type MatchResult = {
  jobId: string;
  /** 0-100, rounded. */
  score: number;
  reasons: MatchReason[];
  /** Skills the posting asks for that the profile does not list. */
  missingSkills: string[];
  matchedSkills: string[];
};

/**
 * Component weights, summing to 1.
 *
 * Semantic similarity is the largest single component but deliberately not a
 * majority: `bge-m3` on a 400-token chunk reliably separates a backend role
 * from a nursing one and does not reliably separate mid from staff, which is
 * what the explicit signals are for.
 */
export const WEIGHTS = {
  SEMANTIC: 0.4,
  SKILLS: 0.25,
  ROLE: 0.1,
  SENIORITY: 0.1,
  LOCATION: 0.1,
  SALARY: 0.05,
} as const satisfies Record<MatchReasonKind, number>;

/** Ordered, so "how far apart" is subtraction rather than a lookup table. */
const SENIORITY_RANK: Record<Seniority, number> = {
  INTERN: 0,
  JUNIOR: 1,
  MID: 2,
  SENIOR: 3,
  STAFF: 4,
  PRINCIPAL: 5,
  LEAD: 5,
  MANAGER: 6,
  DIRECTOR: 7,
};

/**
 * Title markers, longest-first so "senior staff engineer" is not read as
 * "senior" and "head of engineering" is not missed because "lead" matched
 * nothing.
 */
const SENIORITY_MARKERS: [RegExp, Seniority][] = [
  [/\b(intern|internship|working student|werkstudent|praktikum)\b/i, "INTERN"],
  [/\b(junior|jr\.?|entry[- ]level|graduate|einsteiger)\b/i, "JUNIOR"],
  [/\b(director|vp|vice president|head of)\b/i, "DIRECTOR"],
  [/\b(engineering manager|manager|teamlead|team lead)\b/i, "MANAGER"],
  [/\b(principal|distinguished)\b/i, "PRINCIPAL"],
  [/\b(staff)\b/i, "STAFF"],
  [/\b(lead|leiter)\b/i, "LEAD"],
  [/\b(senior|sr\.?|erfahren)\b/i, "SENIOR"],
  [/\b(mid[- ]level|intermediate)\b/i, "MID"],
];

/**
 * Words that appear in a tag list but are not skills.
 *
 * The feeds mix both into one array — Remote OK's tags hold "senior", "usa"
 * and "rust" side by side — so without this, "missing skills: full-time,
 * europe" is shown to the user as a gap to close.
 */
const NON_SKILL_TAGS = new Set([
  "remote",
  "hybrid",
  "onsite",
  "on-site",
  "anywhere",
  "worldwide",
  "full-time",
  "fulltime",
  "part-time",
  "parttime",
  "contract",
  "freelance",
  "internship",
  "intern",
  "temporary",
  "permanent",
  "junior",
  "senior",
  "mid",
  "staff",
  "principal",
  "lead",
  "manager",
  "director",
  "entry-level",
  "english",
  "visa",
  "usa",
  "europe",
  "emea",
  "apac",
  "latam",
  "uk",
  "us",
  "eu",
  "germany",
  "india",
  "canada",
  "vollzeit",
  "teilzeit",
  "unbefristet",
  "befristet",
  "homeoffice",
  "home office",
  /**
   * Job functions, not skills.
   *
   * Jobicy's feed puts `jobIndustry` into the same array as the tech tags, so
   * "Software Engineering" and "Sales" arrive alongside "Kubernetes" and are
   * indistinguishable by shape. As a skill overlap they are worthless — every
   * engineering posting matches "software engineering" — and as something to
   * learn they are nonsense, which is how they were found: the first live run
   * of the learning plan offered a backend engineer two articles on sales.
   */
  "any",
  "sales",
  "marketing",
  "software engineering",
  "business development",
  "technical support",
  "customer support",
  "customer success",
  "recruiting",
  "operations",
  "midweight",
  "qa",
]);

export function normaliseSkill(skill: string): string {
  return skill
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9+#./ -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Looks for a skill in free text.
 *
 * Word boundaries, not `includes`: "r" matched as a substring hits every
 * posting ever written, and "go" matches "going", "google" and "cargo". `\b`
 * does not work on either side of "c++" or ".net", so the boundary is asserted
 * only where the skill's own edge is a word character.
 */
export function mentionsSkill(text: string, skill: string): boolean {
  const normalised = normaliseSkill(skill);
  if (normalised.length < 2) return false;

  const escaped = normalised.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const left = /^[a-z0-9]/.test(normalised) ? "\\b" : "";
  const right = /[a-z0-9]$/.test(normalised) ? "\\b" : "";

  return new RegExp(`${left}${escaped}${right}`, "i").test(text);
}

/** The skills a posting asks for, as far as its tags and text can say. */
export function jobSkills(job: Pick<MatchJob, "tags">): string[] {
  const seen = new Set<string>();
  const skills: string[] = [];

  for (const tag of job.tags) {
    const normalised = normaliseSkill(tag);
    if (!normalised || normalised.length < 2 || normalised.length > 30) continue;
    if (NON_SKILL_TAGS.has(normalised)) continue;
    if (seen.has(normalised)) continue;

    seen.add(normalised);
    skills.push(tag.trim());
  }

  return skills;
}

export function inferSeniority(title: string): Seniority | null {
  for (const [pattern, seniority] of SENIORITY_MARKERS) {
    if (pattern.test(title)) return seniority;
  }
  return null;
}

/** Years of experience, when that is all the profile says. */
function seniorityFromYears(years: number): Seniority {
  if (years < 1) return "INTERN";
  if (years < 2) return "JUNIOR";
  if (years < 5) return "MID";
  if (years < 8) return "SENIOR";
  return "STAFF";
}

type Component = { kind: MatchReasonKind; value: number; detail: string };

function skillComponent(
  candidate: MatchCandidate,
  job: MatchJob,
): {
  component: Component | null;
  matched: string[];
  missing: string[];
} {
  const required = jobSkills(job);
  const haystack = `${job.title} ${job.tags.join(" ")} ${job.descriptionText ?? ""}`;

  const matched: string[] = [];
  for (const skill of candidate.skills) {
    if (mentionsSkill(haystack, skill)) matched.push(skill);
  }

  const owned = new Set(candidate.skills.map(normaliseSkill));
  const missing = required.filter((skill) => {
    const normalised = normaliseSkill(skill);
    if (owned.has(normalised)) return false;
    // "React" covers "react.js"; don't report it as a gap.
    return ![...owned].some(
      (own) => own.length > 2 && (own.includes(normalised) || normalised.includes(own)),
    );
  });

  if (candidate.skills.length === 0) {
    return { component: null, matched, missing };
  }

  /**
   * Scored against what the posting asks for, not against everything the
   * candidate knows. The other way round, a generalist listing forty skills
   * would score 0.1 on a job that wants four of them and has all four.
   */
  const denominator = required.length > 0 ? required.length : candidate.skills.length;
  const value = Math.min(1, matched.length / Math.max(3, Math.min(denominator, 8)));

  const detail =
    matched.length === 0
      ? "None of your listed skills appear in this posting"
      : `Matches ${matched.length} of your skills: ${matched.slice(0, 5).join(", ")}`;

  return { component: { kind: "SKILLS", value, detail }, matched, missing };
}

function roleComponent(candidate: MatchCandidate, job: MatchJob): Component | null {
  if (candidate.targetRoles.length === 0) return null;

  const title = job.title.toLowerCase();
  const hit = candidate.targetRoles.find((role) => {
    const normalised = normaliseSkill(role);
    if (!normalised) return false;
    if (title.includes(normalised)) return true;
    // "Backend Engineer" should match "Senior Engineer, Backend".
    const words = normalised.split(" ").filter((word) => word.length > 3);
    return words.length > 0 && words.every((word) => title.includes(word));
  });

  return {
    kind: "ROLE",
    value: hit ? 1 : 0,
    detail: hit
      ? `The title matches a role you are targeting (${hit})`
      : `The title is not one of your target roles (${candidate.targetRoles.slice(0, 3).join(", ")})`,
  };
}

function seniorityComponent(candidate: MatchCandidate, job: MatchJob): Component | null {
  const jobSeniority = inferSeniority(job.title);
  if (!jobSeniority) return null;

  const candidateSeniority =
    candidate.seniority ??
    (candidate.yearsExperience !== null ? seniorityFromYears(candidate.yearsExperience) : null);
  if (!candidateSeniority) return null;

  const distance = Math.abs(SENIORITY_RANK[candidateSeniority] - SENIORITY_RANK[jobSeniority]);
  // One step apart is a stretch, not a mismatch: people are hired across one
  // level in both directions all the time.
  const value = distance === 0 ? 1 : distance === 1 ? 0.7 : distance === 2 ? 0.3 : 0;

  const label = jobSeniority.toLowerCase();
  const detail =
    distance === 0
      ? `Seniority matches: ${label}`
      : distance === 1
        ? `One level from your own (${label})`
        : `A ${label} role, ${distance} levels from your own`;

  return { kind: "SENIORITY", value, detail };
}

function locationComponent(candidate: MatchCandidate, job: MatchJob): Component | null {
  // No stated preference is not a preference for anywhere; it is no signal.
  if (!candidate.workMode && !candidate.location) return null;

  if (candidate.workMode === "REMOTE") {
    return job.isRemote
      ? { kind: "LOCATION", value: 1, detail: "Remote, which is what you are looking for" }
      : {
          kind: "LOCATION",
          value: 0.1,
          detail: `On-site in ${job.location ?? "an unstated location"}, and you want remote`,
        };
  }

  const samePlace =
    candidate.location && job.location
      ? overlaps(normaliseSkill(candidate.location), normaliseSkill(job.location))
      : false;

  if (samePlace) {
    return { kind: "LOCATION", value: 1, detail: `In ${job.location}, where you are` };
  }
  if (job.isRemote) {
    return { kind: "LOCATION", value: 0.8, detail: "Remote, so your location does not matter" };
  }
  if (!job.location) return null;

  return {
    kind: "LOCATION",
    value: 0.2,
    detail: `In ${job.location}, away from ${candidate.location}`,
  };
}

/** True when the two place strings share a word longer than three letters. */
function overlaps(a: string, b: string): boolean {
  const words = new Set(a.split(" ").filter((word) => word.length > 3));
  return b.split(" ").some((word) => word.length > 3 && words.has(word));
}

function salaryComponent(candidate: MatchCandidate, job: MatchJob): Component | null {
  if (candidate.salaryExpectation === null) return null;
  if (job.salaryMin === null && job.salaryMax === null) return null;

  /**
   * `Profile.salaryExpectation` is in **minor units** and `Job.salaryMin` is in
   * major units — the schema says so in one place and not the other, which is
   * exactly the sort of mismatch that silently rates every job as a 100x pay
   * rise. Compared here in major units.
   */
  const expected = candidate.salaryExpectation / 100;

  // Different currencies are not comparable without a rate nobody is fetching.
  if (
    candidate.salaryCurrency &&
    job.salaryCurrency &&
    candidate.salaryCurrency !== job.salaryCurrency
  ) {
    return null;
  }

  const ceiling = job.salaryMax ?? job.salaryMin!;
  const floor = job.salaryMin ?? job.salaryMax!;
  const currency = job.salaryCurrency ?? "";
  const money = (value: number) => `${currency}${Math.round(value / 1_000)}k`.trim();

  if (floor >= expected) {
    return { kind: "SALARY", value: 1, detail: `Pays from ${money(floor)}, above your target` };
  }
  if (ceiling >= expected) {
    return {
      kind: "SALARY",
      value: 0.7,
      detail: `Tops out around your target (${money(ceiling)})`,
    };
  }

  const ratio = ceiling / expected;
  return {
    kind: "SALARY",
    value: Math.max(0, ratio - 0.5) * 2,
    detail: `Pays up to ${money(ceiling)}, below your target of ${money(expected)}`,
  };
}

/**
 * Scores one posting.
 *
 * `similarity` is the cosine similarity between the candidate's resume vector
 * and the posting's nearest chunk, or null when either side is not indexed —
 * on the free embedding tier that is a normal state, not an error.
 */
export function scoreJob(
  candidate: MatchCandidate,
  job: MatchJob,
  similarity: number | null,
): MatchResult {
  const { component: skills, matched, missing } = skillComponent(candidate, job);

  const components: (Component | null)[] = [
    semanticComponent(similarity),
    skills,
    roleComponent(candidate, job),
    seniorityComponent(candidate, job),
    locationComponent(candidate, job),
    salaryComponent(candidate, job),
  ];

  const present = components.filter((component): component is Component => component !== null);

  // Nothing to go on. Zero is the honest answer, not a default of 50.
  if (present.length === 0) {
    return { jobId: job.id, score: 0, reasons: [], missingSkills: missing, matchedSkills: matched };
  }

  // Renormalised over what is available, so a posting is not punished for the
  // fields its source happens not to publish.
  const coverage = present.reduce((sum, component) => sum + WEIGHTS[component.kind], 0);

  /**
   * Renormalising alone makes a perfect score too cheap: a posting with
   * nothing but tags and a location, matching both, would renormalise to a
   * flat 100% — which is what a run against the real corpus produced, "100%
   * match" on three signals. Damping by how much of the weight was actually
   * available keeps a full score meaning "everything we could check, we
   * checked, and it matched". With every component present this is 1 and
   * changes nothing; with only the deterministic ones — the normal case while
   * a posting waits to be embedded — a flawless match tops out in the low 80s.
   */
  const confidence = 0.55 + 0.45 * coverage;

  const reasons: MatchReason[] = present.map((component) => ({
    kind: component.kind,
    detail: component.detail,
    weight: round((WEIGHTS[component.kind] / coverage) * component.value * confidence * 100),
  }));

  const score = Math.min(100, Math.max(0, round(reasons.reduce((sum, r) => sum + r.weight, 0))));

  return {
    jobId: job.id,
    score,
    // Strongest first: the card shows the top two or three.
    reasons: reasons.sort((a, b) => b.weight - a.weight),
    missingSkills: missing.slice(0, 12),
    matchedSkills: matched,
  };
}

function semanticComponent(similarity: number | null): Component | null {
  if (similarity === null) return null;

  /**
   * Cosine similarity from `bge-m3` on real resume/posting pairs lands roughly
   * between 0.25 and 0.75; mapping that band onto 0-1 is what keeps the
   * component from being a near-constant 0.5 that moves nothing.
   */
  const value = Math.min(1, Math.max(0, (similarity - 0.25) / 0.5));

  const detail =
    value > 0.75
      ? "Your resume reads as a close match for this posting"
      : value > 0.45
        ? "Your resume overlaps with what this posting describes"
        : "Your resume has little in common with this posting";

  return { kind: "SEMANTIC", value, detail };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
