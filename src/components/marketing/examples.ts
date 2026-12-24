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

const BACKEND_ENGINEER: MatchCandidate = {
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

const IOS_DEVELOPER: MatchCandidate = {
  skills: ["Swift", "SwiftUI", "Xcode", "React Native"],
  targetRoles: ["iOS Developer", "Mobile Engineer"],
  seniority: "JUNIOR",
  yearsExperience: 1,
  location: null,
  workMode: "REMOTE",
  salaryExpectation: 5_500_000,
  salaryCurrency: "USD",
};

const DATA_ANALYST: MatchCandidate = {
  skills: ["SQL", "Python", "Tableau", "Postgres"],
  targetRoles: ["Data Analyst"],
  seniority: "MID",
  yearsExperience: 4,
  location: null,
  workMode: "REMOTE",
  salaryExpectation: 8_000_000,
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

const ANALYST_JOB: MatchJob = {
  ...REMOTE,
  id: "example-analyst",
  title: "Data Analyst",
  company: "Specimen Health",
  tags: ["SQL", "Python", "Tableau"],
  descriptionText:
    "Answer the clinic teams' questions in SQL and Python, and keep their Tableau dashboards honest.",
  salaryMin: 70_000,
  salaryMax: 90_000,
  salaryCurrency: "USD",
};

const MOBILE_JOB: MatchJob = {
  ...REMOTE,
  id: "example-mobile",
  title: "Senior Mobile Engineer",
  company: "Demo Transit",
  tags: ["Swift", "Kotlin", "React Native"],
  descriptionText: "Lead our rider app across Swift, Kotlin and React Native.",
  salaryMin: 120_000,
  salaryMax: 150_000,
  salaryCurrency: "USD",
};

const JOBS = [BACKEND_JOB, PLATFORM_JOB, ANALYST_JOB, MOBILE_JOB, IOS_JOB];

/**
 * The people in the hero's window, each with what the embedding model would
 * report for every job in JOBS, in that order.
 */
const PEOPLE = [
  {
    label: "Backend engineer",
    candidate: BACKEND_ENGINEER,
    similarity: [0.66, 0.55, 0.42, 0.44, 0.36],
  },
  { label: "iOS developer", candidate: IOS_DEVELOPER, similarity: [0.4, 0.36, 0.34, 0.58, 0.67] },
  { label: "Data analyst", candidate: DATA_ANALYST, similarity: [0.45, 0.42, 0.68, 0.35, 0.34] },
];

export function scoreBackendJob() {
  return scoreJob(BACKEND_ENGINEER, BACKEND_JOB, PEOPLE[0].similarity[0]);
}

export type HeroJob = { id: string; title: string; company: string };
export type HeroPerson = {
  label: string;
  /** One per job, in the jobs' order. `rank` 0 is the best fit. */
  matches: { score: number; rank: number; reasons: MatchReason[] }[];
};

/** The same postings, scored for three different people. */
export function heroMatches(): { jobs: HeroJob[]; people: HeroPerson[] } {
  return {
    jobs: JOBS.map(({ id, title, company }) => ({ id, title, company })),
    people: PEOPLE.map(({ label, candidate, similarity }) => {
      const scored = JOBS.map((job, index) => scoreJob(candidate, job, similarity[index]));
      return {
        label,
        matches: scored.map(({ score, reasons }, index) => ({
          score,
          reasons,
          rank: scored.filter(
            (other, position) => other.score > score || (other.score === score && position < index),
          ).length,
        })),
      };
    }),
  };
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
