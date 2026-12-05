import { describe, expect, it } from "vitest";

import { chunkText } from "@/server/rag/chunk";
import {
  renderIndustryInsight,
  renderIndustryUpdate,
  renderJob,
  renderLearningItem,
  renderResume,
} from "@/server/rag/indexer";

/**
 * The per-corpus renderers.
 *
 * These are pure, which is the point: what gets embedded is decided here, and
 * the markdown they emit is what the chunker turns into breadcrumbs. A heading
 * dropped here becomes an unattributable passage three steps later.
 */

const job = {
  id: "job-1",
  title: "Senior Rust Engineer",
  company: "Acme",
  location: "Berlin",
  isRemote: true,
  workMode: "REMOTE",
  employmentType: "FULL_TIME",
  salaryMin: 90_000,
  salaryMax: 120_000,
  salaryCurrency: "EUR",
  tags: ["rust", "tokio"],
  descriptionText: "You will own our ingestion pipeline.\n\nWe use Rust and Kafka.",
  url: "https://example.com/jobs/1",
  source: "ARBEITNOW",
  publishedAt: new Date("2026-11-20T00:00:00Z"),
};

describe("renderJob", () => {
  it("puts the title in an H1 and the facts beneath it", () => {
    const document = renderJob(job);

    expect(document.kind).toBe("JOB");
    expect(document.refId).toBe("job-1");
    expect(document.title).toBe("Senior Rust Engineer — Acme");
    expect(document.text.startsWith("# Senior Rust Engineer")).toBe(true);
    expect(document.text).toContain("Acme · Berlin · Remote · full time · 90,000–120,000 EUR");
  });

  it("has no user, so a job is visible to everyone", () => {
    // Only resumes are user-scoped; a shared corpus with a stray userId would
    // be invisible to every other user.
    expect(renderJob(job).userId).toBeUndefined();
  });

  it("carries the fields a citation needs, so rendering a source needs no join", () => {
    expect(renderJob(job).meta).toEqual({
      company: "Acme",
      location: "Berlin",
      isRemote: true,
      url: "https://example.com/jobs/1",
      source: "ARBEITNOW",
      publishedAt: "2026-11-20T00:00:00.000Z",
    });
  });

  it("omits sections it has no data for", () => {
    const sparse = renderJob({
      ...job,
      tags: [],
      descriptionText: null,
      location: null,
      salaryMin: null,
      salaryMax: null,
    });

    expect(sparse.text).not.toContain("## Tags");
    expect(sparse.text).not.toContain("## Description");
    expect(sparse.text).not.toContain("undefined");
    expect(sparse.text).not.toContain("null");
  });

  it("formats a one-sided salary range", () => {
    expect(renderJob({ ...job, salaryMax: null }).text).toContain("90,000 EUR");
    expect(renderJob({ ...job, salaryMin: null }).text).toContain("120,000 EUR");
  });

  it("produces headings the chunker can attribute a passage to", () => {
    const document = renderJob(job);
    const chunks = chunkText(document.text, { maxTokens: 30 });

    const description = chunks.find((chunk) => chunk.text.includes("Kafka"));
    expect(description?.headingPath).toEqual(["Senior Rust Engineer", "Description"]);
  });
});

describe("renderResume", () => {
  const resume = {
    id: "resume-1",
    userId: "user-1",
    title: "Backend resume",
    content: "# Jane\n\n## Experience\n\nRust, five years.",
    isPrimary: true,
  };

  it("is scoped to its owner", () => {
    // This single field is what keeps one person's resume out of another
    // person's retrieval; the filter in retrieve.ts relies on it.
    expect(renderResume(resume).userId).toBe("user-1");
  });

  it("indexes the user's markdown unchanged", () => {
    expect(renderResume(resume).text).toBe(resume.content);
  });
});

describe("renderIndustryInsight", () => {
  const insight = {
    id: "insight-1",
    slug: "tech-software-development",
    growthRate: 12.5,
    demandLevel: "HIGH",
    marketOutlook: "POSITIVE",
    topSkills: ["TypeScript", "Go"],
    keyTrends: ["AI tooling", "Platform engineering"],
    recommendedSkills: ["Kubernetes"],
    lastUpdated: new Date("2026-12-01T00:00:00Z"),
  };

  it("turns structured columns into prose a query can match", () => {
    const document = renderIndustryInsight(insight);

    expect(document.text).toContain("Growth rate: 12.5% per year");
    expect(document.text).toContain("Demand: high");
    expect(document.text).toContain("## Key trends\n\n- AI tooling\n- Platform engineering");
    expect(document.meta).toMatchObject({ industrySlug: "tech-software-development" });
  });
});

describe("renderIndustryUpdate", () => {
  it("leads with the headline and dates it", () => {
    const document = renderIndustryUpdate({
      id: "update-1",
      industrySlug: "tech-software-development",
      kind: "TOOL_RELEASE",
      title: "Postgres 18 ships asynchronous IO",
      summary: "Faster sequential scans on NVMe.",
      url: "https://example.com/pg18",
      source: "Postgres Weekly",
      publishedAt: new Date("2026-09-25T00:00:00Z"),
    });

    expect(document.text.startsWith("# Postgres 18 ships asynchronous IO")).toBe(true);
    expect(document.text).toContain("Postgres Weekly · tool release · 2026-09-25");
  });
});

describe("renderLearningItem", () => {
  it("includes the skills it teaches, which is how a gap finds it", () => {
    const document = renderLearningItem({
      id: "item-1",
      title: "Kubernetes the hard way",
      url: "https://example.com/k8s",
      provider: "GitHub",
      type: "REPO",
      skills: ["Kubernetes", "etcd"],
      level: "HARD",
      estimatedMinutes: 480,
      summary: "Bootstrap a cluster by hand.",
    });

    expect(document.text).toContain("GitHub · repo · hard · 480 min");
    expect(document.text).toContain("## Skills\n\nKubernetes, etcd");
  });

  it("drops empty sections rather than emitting a heading with nothing under it", () => {
    const document = renderLearningItem({
      id: "item-2",
      title: "A talk",
      url: "https://example.com/talk",
      provider: null,
      type: "VIDEO",
      skills: [],
      level: null,
      estimatedMinutes: null,
      summary: null,
    });

    expect(document.text).toBe("# A talk\n\nvideo");
  });
});
