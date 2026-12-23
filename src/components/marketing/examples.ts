import type { PostingPart } from "@/components/marketing/match-demo";
import {
  scoreJob,
  type MatchCandidate,
  type MatchJob,
  type MatchReason,
} from "@/server/jobs/match";

/**
 * Example postings, scored by the function that scores real ones.
 *
 * Computed rather than written out, so the landing page cannot drift from the
 * product: change a weight in match.ts and the numbers here change with it.
 * The postings, the companies and the candidate are made up, and the page says
 * so.
 */

const CANDIDATE: MatchCandidate = {
  skills: ["Go", "Postgres", "Kubernetes", "React"],
  targetRoles: ["Backend Engineer"],
  seniority: "SENIOR",
  yearsExperience: 7,
  location: null,
  workMode: "REMOTE",
  // Minor units, as Profile.salaryExpectation is.
  salaryExpectation: 12_000_000,
  salaryCurrency: "USD",
};

const REMOTE = { location: null, isRemote: true, workMode: "REMOTE" } as const;

export const BACKEND_JOB: MatchJob = {
  ...REMOTE,
  id: "example-backend",
  title: "Senior Backend Engineer",
  company: "Example Freight Co.",
  tags: ["Go", "Postgres", "Kubernetes", "Terraform"],
  descriptionText:
    "You will own the services that price and book shipments. We run Go and Postgres on Kubernetes, and keep the infrastructure in Terraform. The team is six engineers, and each of you is on call one week in six.",
  salaryMin: 110_000,
  salaryMax: 140_000,
  salaryCurrency: "USD",
};

const PLATFORM_JOB: MatchJob = {
  ...REMOTE,
  id: "example-platform",
  title: "Platform Engineer",
  company: "Sample Grid Energy",
  tags: ["Kubernetes", "Go", "Prometheus", "AWS"],
  descriptionText:
    "Look after the Kubernetes clusters our forecasting runs on, write tooling in Go, and watch it all in Prometheus on AWS.",
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
};

const IOS_JOB: MatchJob = {
  ...REMOTE,
  id: "example-ios",
  title: "Junior iOS Developer",
  company: "Placeholder Apps",
  tags: ["Swift", "SwiftUI", "Xcode"],
  descriptionText: "Build screens for our app in Swift and SwiftUI, with a senior beside you.",
  salaryMin: 50_000,
  salaryMax: 60_000,
  salaryCurrency: "USD",
};

/** Each posting, and what the embedding model would report for it. */
const SCORED: [MatchJob, number][] = [
  [BACKEND_JOB, 0.66],
  [PLATFORM_JOB, 0.55],
  [IOS_JOB, 0.36],
];

export function scoreBackendJob() {
  return scoreJob(CANDIDATE, BACKEND_JOB, SCORED[0][1]);
}

export type HeroExample = {
  id: string;
  title: string;
  company: string;
  score: number;
  reasons: MatchReason[];
  missingSkills: string[];
};

export function heroExamples(): HeroExample[] {
  return SCORED.map(([job, similarity]) => {
    const { score, reasons, missingSkills } = scoreJob(CANDIDATE, job, similarity);
    return { id: job.id, title: job.title, company: job.company, score, reasons, missingSkills };
  });
}

/** The backend posting's text, cut at the phrases that earned points. */
export const BACKEND_TITLE: PostingPart[] = [
  { text: "Senior", kind: "SENIORITY" },
  { text: " " },
  { text: "Backend Engineer", kind: "ROLE" },
];

export const BACKEND_BODY: PostingPart[] = [
  { text: "You will own the services that price and book shipments", kind: "SEMANTIC" },
  { text: ". We run " },
  { text: "Go and Postgres on Kubernetes", kind: "SKILLS" },
  { text: ", and keep the infrastructure in Terraform. This role is " },
  { text: "fully remote", kind: "LOCATION" },
  { text: " and pays " },
  { text: "$110,000 to $140,000", kind: "SALARY" },
  { text: " a year." },
];

/** The part of a posting that earns nothing, as most of it does. */
export const BACKEND_REST =
  "The team is six engineers, and each of you is on call one week in six. You will write design notes before the code, and review other people's.";
