import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { client } from "@/lib/prisma";

/**
 * Resumes: versions, multiple resumes, and the teardown.
 *
 * Against real Postgres, because two of the interesting constraints only exist
 * there: the partial unique index that allows exactly one primary resume per
 * user, and the cascade from a resume to its versions and analyses.
 *
 * The model call is stubbed; everything it is given — the ATS audit and the
 * counted keyword gaps — is computed for real.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

const USER = "resume-user";
const OTHER = "resume-user-other";
const JOB = "resume-job";

const profile = {
  id: USER,
  profile: { industry: "tech", seniority: "SENIOR", targetRoles: ["Platform Engineer"] },
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth/require-user", () => ({
  requireUserForAction: async () => profile,
}));

const runStructured = vi.fn();
vi.mock("@/server/ai/run", () => ({ runStructured }));

// Retrieval needs an embedding model; the teardown must not depend on one.
vi.mock("@/server/rag/ground", () => ({
  ground: async () => ({ excerpts: [], citations: [], chunks: [], tokens: 0 }),
}));

const {
  createResume,
  deleteResume,
  getResumeVersions,
  listResumes,
  restoreResumeVersion,
  saveResume,
  setPrimaryResume,
} = await import("@/actions/resume");
const { auditResumeNow, roastResume } = await import("@/actions/resume-roast");
const { keywordGaps } = await import("@/server/resume/keywords");

const RESUME_TEXT = `## Jane Developer

### Contact Information

- Email: jane@example.com
- Phone: +49 151 2345 6789

### Skills

TypeScript, Go, Postgres, Kubernetes, gRPC

### Work Experience

**Senior Engineer** at Acme — 2021 - Present

- Led a migration of 40 services, cutting deploy time by 70%
- Reduced p99 latency from 1.2s to 180ms
- Mentored 4 engineers
- Built an idempotency layer that removed $40k of duplicate charges a month
- Automated reconciliation, saving 15 hours a week

### Education

**BSc Computer Science** — 2014 - 2017
`;

const MODEL_OUTPUT = {
  writingScore: 72,
  sections: [
    { section: "experience", grade: 8, comment: "Strong, quantified bullets throughout." },
    { section: "skills", grade: 6, comment: "A list, with no sense of depth." },
    { section: "summary", grade: 0, comment: "There is no summary at all." },
  ],
  verdict:
    "The experience section does its job and the metrics are real, but there is no summary, so a screener has to infer what you are applying for from six years of bullets.",
  roast: "Six years of excellent work, filed under 'guess what I do'.",
  strengths: ["Every experience bullet carries a number that means something."],
  issues: [
    {
      severity: "HIGH" as const,
      section: "summary" as const,
      problem: "No summary, so the first thing a screener reads is a job title from 2021.",
      fix: "Add two lines naming the role you want and the system you are best at building.",
      before: null,
      after: "Backend engineer, seven years on payments. I make money movement boring.",
    },
    {
      severity: "MEDIUM" as const,
      section: "skills" as const,
      problem: "The skills list is undifferentiated.",
      fix: "Split into what you would be hired for and what you have touched.",
      before: "TypeScript, Go, Postgres, Kubernetes, gRPC",
      after: "Core: Go, Postgres, Kubernetes. Also: TypeScript, gRPC.",
    },
  ],
};

async function wipe() {
  await client.resumeAnalysis.deleteMany({ where: { resume: { userId: { in: [USER, OTHER] } } } });
  await client.resume.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.jobMatch.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.job.deleteMany({ where: { id: JOB } });
  await client.user.deleteMany({ where: { id: { in: [USER, OTHER] } } });
}

beforeEach(async () => {
  await wipe();
  runStructured.mockResolvedValue({
    object: MODEL_OUTPUT,
    model: "test-model",
    tokensUsed: 1_234,
  });

  await client.user.createMany({
    data: [
      { id: USER, name: "Resume", email: "resume@jobgenie.local", updatedAt: new Date() },
      { id: OTHER, name: "Other", email: "resume-other@jobgenie.local", updatedAt: new Date() },
    ],
  });

  await client.job.create({
    data: {
      id: JOB,
      source: "ARBEITNOW",
      sourceId: "resume-1",
      url: "https://example.test/resume-1",
      title: "Platform Engineer",
      company: "Ferrous",
      tags: ["Terraform", "Kubernetes", "Go", "remote", "senior"],
      descriptionText: "Terraform, Kubernetes and Go. You will own the platform.",
      publishedAt: new Date(),
      fingerprint: "resume-fp-1",
    },
  });
});

afterAll(wipe);

describe("versions", () => {
  it("keeps the content it replaced", async () => {
    // ResumeVersion was in the schema with nothing writing to it, so every
    // save destroyed the previous draft — in an editor whose whole job is
    // iterating on wording.
    const resume = await saveResume("First draft");
    await saveResume("Second draft", resume.id);
    await saveResume("Third draft", resume.id);

    const versions = await getResumeVersions(resume.id);

    expect(versions.map((version) => version.version)).toEqual([2, 1]);
    expect(versions[0].content).toBe("Second draft");
    expect(versions[1].content).toBe("First draft");

    const current = await client.resume.findUniqueOrThrow({ where: { id: resume.id } });
    expect(current.content).toBe("Third draft");
  });

  it("does not snapshot an unchanged save", async () => {
    const resume = await saveResume("Same text");
    await saveResume("Same text", resume.id);
    await saveResume("Same text", resume.id);

    // Autosave on an untouched document would otherwise fill the history with
    // identical rows.
    expect(await getResumeVersions(resume.id)).toHaveLength(0);
  });

  it("restores a version, snapshotting what it replaces", async () => {
    const resume = await saveResume("Original");
    await saveResume("Rewritten", resume.id);

    const [version] = await getResumeVersions(resume.id);
    await restoreResumeVersion(resume.id, version.id);

    const current = await client.resume.findUniqueOrThrow({ where: { id: resume.id } });
    expect(current.content).toBe("Original");

    // Undoing a restore has to be possible too.
    const versions = await getResumeVersions(resume.id);
    expect(versions[0].content).toBe("Rewritten");
    expect(versions[0].note).toContain("Restored version 1");
  });

  it("will not restore another user's version", async () => {
    const theirs = await client.resume.create({
      data: {
        userId: OTHER,
        title: "Theirs",
        content: "secret",
        versions: { create: { version: 1, content: "their old draft" } },
      },
      include: { versions: true },
    });

    await expect(restoreResumeVersion(theirs.id, theirs.versions[0].id)).rejects.toThrow(
      /not yours/i,
    );
  });

  it("goes when the resume goes", async () => {
    const resume = await saveResume("First");
    await saveResume("Second", resume.id);

    await deleteResume(resume.id);
    expect(await client.resumeVersion.count({ where: { resumeId: resume.id } })).toBe(0);
  });
});

describe("several resumes", () => {
  it("allows exactly one primary", async () => {
    /**
     * The constraint is a partial unique index — UNIQUE (userId) WHERE
     * isPrimary — which Prisma cannot express, so it lives in migration SQL
     * and can only be tested against a real database.
     */
    const first = await createResume("Backend");
    const second = await createResume("Platform");

    expect(first.isPrimary).toBe(true);
    // A second resume never steals primary on creation.
    expect(second.isPrimary).toBe(false);

    await setPrimaryResume(second.id);

    const resumes = await client.resume.findMany({ where: { userId: USER } });
    expect(resumes.filter((resume) => resume.isPrimary).map((resume) => resume.id)).toEqual([
      second.id,
    ]);
  });

  it("promotes another resume when the primary is deleted", async () => {
    // Otherwise getResume() silently falls back to "most recently updated",
    // which changes which resume the cover-letter generator grounds itself in.
    const first = await createResume("Backend");
    const second = await createResume("Platform");

    await deleteResume(first.id);

    const remaining = await client.resume.findUniqueOrThrow({ where: { id: second.id } });
    expect(remaining.isPrimary).toBe(true);
  });

  it("lists each resume with its latest score", async () => {
    const resume = await saveResume(RESUME_TEXT);
    await roastResume(resume.id);

    const [listed] = await listResumes();

    expect(listed.id).toBe(resume.id);
    expect(listed.analyses[0].overallScore).toBeGreaterThan(0);
    expect(listed._count.analyses).toBe(1);
  });

  it("will not touch another user's resume", async () => {
    const theirs = await client.resume.create({
      data: { userId: OTHER, title: "Theirs", content: "secret" },
      select: { id: true },
    });

    await expect(saveResume("overwritten", theirs.id)).rejects.toThrow(/not yours/i);
    await expect(setPrimaryResume(theirs.id)).rejects.toThrow(/not yours/i);
    await expect(deleteResume(theirs.id)).rejects.toThrow(/not yours/i);

    const unchanged = await client.resume.findUniqueOrThrow({ where: { id: theirs.id } });
    expect(unchanged.content).toBe("secret");
  });
});

describe("keyword gaps", () => {
  it("counts demand from the user's own matches", async () => {
    await client.jobMatch.create({
      data: { userId: USER, jobId: JOB, score: 80, reasons: [], missingSkills: [] },
    });

    const report = await keywordGaps(USER, RESUME_TEXT);

    expect(report.source).toBe("matches");
    expect(report.sampleSize).toBe(1);
    // Terraform is asked for and absent; Go and Kubernetes are both present.
    expect(report.gaps.map((gap) => gap.keyword)).toEqual(["Terraform"]);
    expect(report.covered).toContain("Kubernetes");
    expect(report.gaps[0].postings).toBe(1);
  });

  it("prefers a target posting when there is one", async () => {
    const report = await keywordGaps(USER, RESUME_TEXT, { jobId: JOB });

    expect(report.source).toBe("job");
    expect(report.sampleSize).toBe(1);
  });

  it("falls back to the corpus for a user with no matches yet", async () => {
    // A new user before the first matches:compute run.
    const report = await keywordGaps(USER, RESUME_TEXT);
    expect(report.source).toBe("corpus");
  });

  it("never reports a posting's metadata as a skill to learn", async () => {
    // The feeds mix "senior", "remote" and "rust" into one tag array.
    const report = await keywordGaps(USER, "Nothing in here at all.", { jobId: JOB });

    expect(report.gaps.map((gap) => gap.keyword)).not.toContain("remote");
    expect(report.gaps.map((gap) => gap.keyword)).not.toContain("senior");
  });

  it("drops a board's department labels, which arrive in the same tag array", async () => {
    /**
     * The first run against real postings returned "All Cost Center",
     * "Customer Cluster Finance" and "Platform - SRE" as keywords to add to a
     * resume: Arbeitnow's internal cost-centre labels, shaped exactly like
     * "React" as far as the tag array is concerned.
     *
     * What separates them is corroboration — a real requirement is also
     * written in the posting's prose, and a filing label never is.
     */
    const taxonomy = await client.job.create({
      data: {
        source: "ARBEITNOW",
        sourceId: "resume-taxonomy",
        url: "https://example.test/resume-taxonomy",
        title: "Staff Engineer",
        company: "Initech",
        tags: [
          "All Cost Center",
          "Customer Cluster Finance",
          "Platform - SRE",
          "DevOps & Infrastructure",
          "Terraform",
        ],
        descriptionText: "You will own our Terraform estate end to end.",
        publishedAt: new Date(),
        fingerprint: "resume-fp-taxonomy",
      },
      select: { id: true },
    });

    const report = await keywordGaps(USER, "Nothing in here at all.", {
      jobId: taxonomy.id,
    });

    expect(report.gaps.map((gap) => gap.keyword)).toEqual(["Terraform"]);

    await client.job.delete({ where: { id: taxonomy.id } });
  });

  it("falls back to shape alone when a posting has no prose to check against", async () => {
    // Some feeds give tags and nothing else. Discarding the posting entirely
    // would be worse than trusting its well-shaped tags.
    const bare = await client.job.create({
      data: {
        source: "REMOTIVE",
        sourceId: "resume-bare",
        url: "https://example.test/resume-bare",
        title: "Engineer",
        company: "Hooli",
        tags: ["Rust", "All Cost Center"],
        descriptionText: null,
        publishedAt: new Date(),
        fingerprint: "resume-fp-bare",
      },
      select: { id: true },
    });

    const report = await keywordGaps(USER, "Nothing in here at all.", { jobId: bare.id });

    expect(report.gaps.map((gap) => gap.keyword)).toEqual(["Rust"]);

    await client.job.delete({ where: { id: bare.id } });
  });
});

describe("roastResume", () => {
  it("stores the deterministic ATS score, not the model's opinion of it", async () => {
    const resume = await saveResume(RESUME_TEXT);

    const result = await roastResume(resume.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { auditResume } = await import("@/server/resume/ats");
    expect(result.data.atsScore).toBe(auditResume(RESUME_TEXT).score);

    const stored = await client.resumeAnalysis.findUniqueOrThrow({
      where: { id: result.data.analysisId },
    });
    expect(stored.atsScore).toBe(result.data.atsScore);
    // Blended: two thirds the writing, one third the audit.
    expect(stored.overallScore).toBe(Math.round(72 * 0.65 + stored.atsScore * 0.35));
    expect(stored.tokensUsed).toBe(1_234);
    expect(stored.promptVersion).toBe("resume-roast/1");
  });

  it("hands the model the audit and the counted gaps as fact", async () => {
    const resume = await saveResume(RESUME_TEXT);
    await roastResume(resume.id, { jobId: JOB });

    const { prompt } = runStructured.mock.calls[0][0];

    // Without this the model invents its own ATS score, and the number on
    // screen moves when nothing about the document changed.
    expect(prompt).toContain("ATS audit (already computed; treat as fact)");
    expect(prompt).toContain("Keyword demand (counted, not estimated)");
    expect(prompt).toContain("Terraform");
    expect(prompt).toContain("the target posting");
  });

  it("keeps the roast for the brutal tone only", async () => {
    const resume = await saveResume(RESUME_TEXT);

    const polite = await roastResume(resume.id, { tone: "constructive" });
    const blunt = await roastResume(resume.id, { tone: "brutal" });

    expect(polite.ok && polite.data.roast).toBeNull();
    expect(blunt.ok && blunt.data.roast).toContain("guess what I do");

    // And being roasted is opt-in: the stored row for the polite run has none.
    const stored = await client.resumeAnalysis.findMany({
      where: { resumeId: resume.id },
      orderBy: { createdAt: "asc" },
    });
    expect(stored[0].roast).toBeNull();
    expect(stored[1].roast).not.toBeNull();
  });

  it("links the analysis to the posting it was scored against", async () => {
    const resume = await saveResume(RESUME_TEXT);
    const result = await roastResume(resume.id, { jobId: JOB });

    expect(result.ok && result.data.job).toMatchObject({ title: "Platform Engineer" });
    const stored = await client.resumeAnalysis.findFirstOrThrow({
      where: { resumeId: resume.id },
    });
    expect(stored.jobId).toBe(JOB);
  });

  it("refuses a resume that is not the user's", async () => {
    const theirs = await client.resume.create({
      data: { userId: OTHER, title: "Theirs", content: RESUME_TEXT },
      select: { id: true },
    });

    const result = await roastResume(theirs.id);

    // aiResult turns it into a typed failure rather than a thrown stack trace.
    expect(result.ok).toBe(false);
    expect(runStructured).not.toHaveBeenCalled();
    expect(await client.resumeAnalysis.count({ where: { resumeId: theirs.id } })).toBe(0);
  });

  it("reports a model failure without storing a half-analysis", async () => {
    const resume = await saveResume(RESUME_TEXT);
    runStructured.mockRejectedValue(new Error("provider exploded"));

    const result = await roastResume(resume.id);

    expect(result.ok).toBe(false);
    expect(await client.resumeAnalysis.count({ where: { resumeId: resume.id } })).toBe(0);
  });
});

describe("auditResumeNow", () => {
  it("returns the audit and gaps with no model call at all", async () => {
    /**
     * Two thirds of the feedback in this product does not need a model, and
     * putting all of it behind one was the old design's mistake: a user who
     * has spent their daily quota still gets this.
     */
    const resume = await saveResume(RESUME_TEXT);

    const result = await auditResumeNow(resume.id);

    expect(result!.audit.score).toBeGreaterThan(0);
    expect(result!.audit.checks.length).toBeGreaterThan(5);
    expect(result!.keywords.source).toBeDefined();
    expect(runStructured).not.toHaveBeenCalled();
  });

  it("is null for someone else's resume", async () => {
    const theirs = await client.resume.create({
      data: { userId: OTHER, title: "Theirs", content: RESUME_TEXT },
      select: { id: true },
    });

    expect(await auditResumeNow(theirs.id)).toBeNull();
  });
});
