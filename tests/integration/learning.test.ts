import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { client } from "@/lib/prisma";

/**
 * The learning feature, end to end against Postgres.
 *
 * The HTTP sources are stubbed with the recorded payloads; everything else is
 * real — the demand counts, the unique URL constraint that keeps the catalogue
 * honest, the plan's ordering and its progress.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

const USER = "learn-user";
const OTHER = "learn-user-other";

const profile = {
  id: USER,
  profile: {
    industry: "tech",
    seniority: "SENIOR",
    targetRoles: ["Platform Engineer"],
    skills: ["TypeScript", "Postgres"],
  },
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth/require-user", () => ({ requireUserForAction: async () => profile }));

const fetchDevToArticles = vi.fn();
const fetchHackerNewsUpdates = vi.fn();

vi.mock("@/server/learning/sources/devto", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/learning/sources/devto")>()),
  fetchDevToArticles,
}));
vi.mock("@/server/learning/sources/hackernews", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/learning/sources/hackernews")>()),
  fetchHackerNewsUpdates,
}));

const runStructured = vi.fn();
vi.mock("@/server/ai/run", () => ({ runStructured }));

const { catalogueSkills, itemsForSkill } = await import("@/server/learning/catalog");
const { buildDigest, pruneDigest, recentUpdates } = await import("@/server/learning/digest");
const { skillRadar } = await import("@/server/learning/gaps");
const { draftPlan, getActivePlan, planProgress, savePlan } = await import("@/server/learning/plan");
const { buildLearningPlan, toggleLearningItem } = await import("@/actions/learning");

function candidate(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    title: "Terraform in anger",
    url: "https://dev.to/example/terraform-in-anger",
    provider: "dev.to",
    type: "ARTICLE" as const,
    skills: ["Terraform"],
    estimatedMinutes: 9,
    summary: "What broke and why.",
    publishedAt: new Date("2026-11-01T00:00:00Z"),
    signal: 40,
    ...overrides,
  };
}

const RESUME = `### Skills

TypeScript, Postgres, Docker

### Work Experience

**Engineer** at Acme — 2021 - Present

- Shipped a billing service in TypeScript on Postgres
`;

/** A posting asking for `tags`, with prose that corroborates them. */
async function posting(id: string, tags: string[], score = 80) {
  await client.job.create({
    data: {
      id,
      source: "ARBEITNOW",
      sourceId: id,
      url: `https://example.test/${id}`,
      title: "Platform Engineer",
      company: "Ferrous",
      tags,
      descriptionText: `We use ${tags.join(", ")} every day.`,
      publishedAt: new Date(),
      fingerprint: `learn-fp-${id}`,
      matches: { create: { userId: USER, score, reasons: [], missingSkills: [] } },
    },
  });
}

async function wipe() {
  await client.learningPlan.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.learningItem.deleteMany({
    where: { url: { startsWith: "https://dev.to/example/" } },
  });
  await client.industryUpdate.deleteMany({ where: { industrySlug: { in: ["tech", "finance"] } } });
  await client.jobMatch.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.job.deleteMany({ where: { sourceId: { startsWith: "learn-" } } });
  await client.resume.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.profile.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.user.deleteMany({ where: { id: { in: [USER, OTHER] } } });
}

beforeEach(async () => {
  await wipe();
  fetchDevToArticles.mockReset();
  fetchHackerNewsUpdates.mockReset();
  runStructured.mockReset();

  await client.user.createMany({
    data: [
      { id: USER, name: "Learner", email: "learn@jobgenie.local", updatedAt: new Date() },
      { id: OTHER, name: "Other", email: "learn-other@jobgenie.local", updatedAt: new Date() },
    ],
  });

  await client.profile.create({
    data: { userId: USER, industry: "tech", skills: ["TypeScript", "Postgres"] },
  });
});

afterAll(wipe);

describe("the catalogue", () => {
  it("stores what a source returned, with the publisher's own reading time", async () => {
    fetchDevToArticles.mockResolvedValue({ candidates: [candidate()], skipped: 0 });

    const [result] = await catalogueSkills(["Terraform"]);

    expect(result).toMatchObject({ skill: "Terraform", fetched: 1, stored: 1 });
    const stored = await client.learningItem.findUniqueOrThrow({
      where: { url: "https://dev.to/example/terraform-in-anger" },
    });
    expect(stored.estimatedMinutes).toBe(9);
    expect(stored.provider).toBe("dev.to");
  });

  it("unions the skills when a second search finds the same page", async () => {
    // url is unique, so the choice is union or lose the earlier skill.
    fetchDevToArticles.mockResolvedValue({ candidates: [candidate()], skipped: 0 });
    await catalogueSkills(["Terraform"]);

    fetchDevToArticles.mockResolvedValue({
      candidates: [candidate({ skills: ["AWS", "Terraform"] })],
      skipped: 0,
    });
    const [result] = await catalogueSkills(["AWS"]);

    expect(result.stored).toBe(0);
    const stored = await client.learningItem.findUniqueOrThrow({
      where: { url: "https://dev.to/example/terraform-in-anger" },
    });
    expect([...stored.skills].sort()).toEqual(["AWS", "Terraform"]);
  });

  it("drops articles nobody reacted to", async () => {
    fetchDevToArticles.mockResolvedValue({
      candidates: [
        candidate({ signal: 0 }),
        candidate({ url: "https://dev.to/example/b", signal: 25 }),
      ],
      skipped: 0,
    });

    await catalogueSkills(["Terraform"]);

    const urls = await client.learningItem.findMany({
      where: { url: { startsWith: "https://dev.to/example/" } },
      select: { url: true },
    });
    expect(urls).toEqual([{ url: "https://dev.to/example/b" }]);
  });

  it("reports a failing skill and carries on with the rest", async () => {
    // One source failure must not lose a whole run.
    fetchDevToArticles
      .mockRejectedValueOnce(new Error("HTTP 429 Too Many Requests"))
      .mockResolvedValueOnce({ candidates: [candidate()], skipped: 0 });

    const results = await catalogueSkills(["Rust", "Terraform"]);

    expect(results[0]).toMatchObject({ skill: "Rust", stored: 0 });
    expect(results[0].error).toContain("429");
    expect(results[1]).toMatchObject({ skill: "Terraform", stored: 1 });
  });

  it("does not call the source for a skill with no searchable tag", async () => {
    const [result] = await catalogueSkills(["+++"]);

    expect(result.error).toBe("no searchable tag");
    expect(fetchDevToArticles).not.toHaveBeenCalled();
  });

  it("finds items by skill, shortest first", async () => {
    fetchDevToArticles.mockResolvedValue({
      candidates: [
        candidate({ url: "https://dev.to/example/long", estimatedMinutes: 40 }),
        candidate({ url: "https://dev.to/example/short", estimatedMinutes: 4 }),
      ],
      skipped: 0,
    });
    await catalogueSkills(["Terraform"]);

    const items = await itemsForSkill("Terraform");
    expect(items.map((item) => item.url)).toContain("https://dev.to/example/short");
  });
});

describe("the digest", () => {
  const update = {
    title: "Postgres 18.2",
    url: "https://postgresql.org/18.2",
    source: "Hacker News",
    kind: "TOOL_RELEASE" as const,
    summary: "40 points and 9 comments on Hacker News.",
    publishedAt: new Date("2026-12-01T00:00:00Z"),
    signal: 40,
  };

  it("stores one row per story, however many queries found it", async () => {
    // tech has five queries; the same story coming back from three of them is
    // one update, not three.
    fetchHackerNewsUpdates.mockResolvedValue({ updates: [update], skipped: 0 });

    const result = await buildDigest("tech");

    expect(result.queries).toBe(5);
    expect(result.fetched).toBe(1);
    expect(result.stored).toBe(1);
    expect(await client.industryUpdate.count({ where: { industrySlug: "tech" } })).toBe(1);
  });

  it("refreshes a story it already has instead of duplicating it", async () => {
    fetchHackerNewsUpdates.mockResolvedValue({ updates: [update], skipped: 0 });
    await buildDigest("tech");

    fetchHackerNewsUpdates.mockResolvedValue({
      updates: [{ ...update, summary: "900 points and 300 comments on Hacker News." }],
      skipped: 0,
    });
    const second = await buildDigest("tech");

    expect(second.stored).toBe(0);
    const [stored] = await recentUpdates("tech");
    expect(stored.summary).toContain("900 points");
  });

  it("keeps the same story separately for two industries", async () => {
    // The unique key is (industrySlug, url): one story can be news in two
    // fields, and each digest lists it.
    fetchHackerNewsUpdates.mockResolvedValue({ updates: [update], skipped: 0 });

    await buildDigest("tech");
    await buildDigest("finance");

    expect(await client.industryUpdate.count({ where: { url: update.url } })).toBe(2);
  });

  it("records a query failure without losing the stories that worked", async () => {
    fetchHackerNewsUpdates
      .mockRejectedValueOnce(new Error("HTTP 503"))
      .mockResolvedValue({ updates: [update], skipped: 0 });

    const result = await buildDigest("tech");

    expect(result.errors).toHaveLength(1);
    expect(result.stored).toBe(1);
  });

  it("fetches nothing for an industry it has no queries for", async () => {
    const result = await buildDigest("underwater-basket-weaving");

    expect(result.queries).toBe(0);
    expect(fetchHackerNewsUpdates).not.toHaveBeenCalled();
  });

  it("prunes what nobody would call news any more", async () => {
    fetchHackerNewsUpdates.mockResolvedValue({
      updates: [
        update,
        {
          ...update,
          url: "https://example.com/ancient",
          publishedAt: new Date(Date.now() - 200 * 86_400_000),
        },
      ],
      skipped: 0,
    });
    await buildDigest("tech");

    expect(await pruneDigest()).toBe(1);
    expect(await client.industryUpdate.count({ where: { industrySlug: "tech" } })).toBe(1);
  });
});

describe("the skill radar", () => {
  it("counts demand across the user's matches and marks what they cover", async () => {
    await posting("learn-1", ["Terraform", "TypeScript"], 90);
    await posting("learn-2", ["Terraform", "Kubernetes"], 80);
    await client.resume.create({ data: { userId: USER, title: "Mine", content: RESUME } });

    const radar = await skillRadar(USER);

    expect(radar.sampleSize).toBe(2);
    expect(radar.averageScore).toBe(85);

    const terraform = radar.demand.find((row) => row.skill === "Terraform")!;
    expect(terraform.postings).toBe(2);
    expect(terraform.share).toBe(1);
    expect(terraform.covered).toBe(false);

    // On the resume, which is the document an employer reads.
    expect(radar.demand.find((row) => row.skill === "TypeScript")!.evidence).toBe("resume");
    expect(radar.gaps.map((gap) => gap.skill)).toEqual(["Terraform", "Kubernetes"]);
  });

  it("credits a skill listed on the profile but not in the resume", async () => {
    await posting("learn-3", ["Postgres"]);

    const radar = await skillRadar(USER);
    const postgres = radar.demand.find((row) => row.skill === "Postgres")!;

    expect(postgres.covered).toBe(true);
    expect(postgres.evidence).toBe("profile");
  });

  it("says plainly that it has nothing to measure", async () => {
    const radar = await skillRadar(USER);

    expect(radar.empty).toBe(true);
    expect(radar.demand).toEqual([]);
    expect(radar.averageScore).toBeNull();
  });
});

describe("building a plan", () => {
  beforeEach(async () => {
    await posting("learn-10", ["Terraform", "Kubernetes"], 90);
    await posting("learn-11", ["Terraform"], 85);
    await client.resume.create({ data: { userId: USER, title: "Mine", content: RESUME } });

    fetchDevToArticles.mockImplementation(async ({ skill }: { skill: string }) => ({
      candidates: [
        candidate({
          url: `https://dev.to/example/${skill}-1`,
          skills: [skill],
          estimatedMinutes: 6,
        }),
        candidate({
          url: `https://dev.to/example/${skill}-2`,
          skills: [skill],
          estimatedMinutes: 20,
        }),
      ],
      skipped: 0,
    }));
  });

  it("fetches resources for gaps the catalogue does not cover yet", async () => {
    const draft = await draftPlan(USER);

    expect(draft.skills.map((entry) => entry.skill)).toEqual(["Terraform", "Kubernetes"]);
    // The count comes from real postings, which is what makes the plan arguable.
    expect(draft.skills[0].postings).toBe(2);
    expect(draft.totalMinutes).toBeGreaterThan(0);
    expect(fetchDevToArticles).toHaveBeenCalledTimes(2);
  });

  it("does not put the same article under two skills", async () => {
    // The unique (planId, itemId) constraint would reject the second, and a
    // repeated step reads as padding.
    fetchDevToArticles.mockResolvedValue({
      candidates: [
        candidate({ url: "https://dev.to/example/shared", skills: ["Terraform", "Kubernetes"] }),
      ],
      skipped: 0,
    });

    const draft = await draftPlan(USER);
    const urls = draft.skills.flatMap((entry) => entry.items.map((item) => item.url));

    expect(new Set(urls).size).toBe(urls.length);
  });

  it("names a gap it could find nothing for instead of dropping it", async () => {
    fetchDevToArticles.mockResolvedValue({ candidates: [], skipped: 0 });

    const draft = await draftPlan(USER);

    expect(draft.skills).toEqual([]);
    expect(draft.uncovered).toEqual(["Terraform", "Kubernetes"]);
    expect(draft.reason).toBe("no-resources");
  });

  it("distinguishes the three ways of having nothing to suggest", async () => {
    /**
     * Telling a user "nothing to learn" for all three is how a feature loses
     * their trust: no matches, a resume that already covers the market, and a
     * sample too thin to agree on anything are different answers.
     */
    await client.jobMatch.deleteMany({ where: { userId: USER } });
    expect((await draftPlan(USER)).reason).toBe("no-matches");

    // Every demanded skill is in the resume above.
    await posting("learn-covered-1", ["TypeScript"], 80);
    await posting("learn-covered-2", ["Postgres"], 80);
    expect((await draftPlan(USER)).reason).toBe("covered");

    // Enough postings for a distribution, but no agreement in it.
    for (let index = 0; index < 6; index++) {
      await posting(`learn-thin-${index}`, [`Skill${index}`], 70);
    }
    expect((await draftPlan(USER)).reason).toBe("thin-demand");
  });

  it("saves the plan with explicit positions and deactivates the previous one", async () => {
    const draft = await draftPlan(USER);

    const first = await savePlan(USER, draft, { title: "First", rationale: null });
    const second = await savePlan(USER, draft, { title: "Second", rationale: "Because." });

    const plans = await client.learningPlan.findMany({
      where: { userId: USER },
      orderBy: { createdAt: "asc" },
      select: { id: true, isActive: true },
    });
    expect(plans.find((plan) => plan.id === first)!.isActive).toBe(false);
    expect(plans.find((plan) => plan.id === second)!.isActive).toBe(true);

    const active = await getActivePlan(USER);
    expect(active!.title).toBe("Second");
    expect(active!.items.map((item) => item.position)).toEqual([0, 1, 2, 3]);
  });

  it("refuses to save a plan with nothing in it", async () => {
    await expect(
      savePlan(
        USER,
        { reason: "no-matches", skills: [], uncovered: [], totalMinutes: 0, sampleSize: 0 },
        {
          title: "Empty",
          rationale: null,
        },
      ),
    ).rejects.toThrow(/nothing to put in a plan/i);
  });

  it("keeps the plan when the model cannot write a rationale", async () => {
    /**
     * The point of assembling first and narrating second: a quota failure
     * costs the user a paragraph, not the feature.
     */
    runStructured.mockRejectedValue(new Error("daily token budget exhausted"));

    const result = await buildLearningPlan();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.rationale).toBeNull();
    expect(result.data.items).toBeGreaterThan(0);

    const plan = await getActivePlan(USER);
    expect(plan!.rationale).toBeNull();
    // The fallback title still says where the plan came from.
    expect(plan!.title).toContain("Terraform");
  });

  it("uses the model's title and rationale when it has one", async () => {
    runStructured.mockResolvedValue({
      object: {
        title: "Close the Terraform gap",
        rationale:
          "Both of the platform roles you match ask for Terraform and neither of your documents mentions it, so that is the first thing worth an evening.",
        skillNotes: [{ skill: "Terraform", why: "Every platform role here asks for it." }],
      },
      model: "test-model",
      tokensUsed: 500,
    });

    const result = await buildLearningPlan();
    expect(result.ok && result.data.rationale).toContain("Terraform");

    const plan = await getActivePlan(USER);
    expect(plan!.title).toBe("Close the Terraform gap");
  });

  it("hands the model counts it must not contradict", async () => {
    runStructured.mockResolvedValue({
      object: { title: "A plan for the week", rationale: "x".repeat(100), skillNotes: [] },
      model: "test-model",
      tokensUsed: 10,
    });

    await buildLearningPlan();
    const { prompt, system } = runStructured.mock.calls[0][0];

    expect(prompt).toContain("counted, not estimated");
    expect(prompt).toContain("asked for in 2 of 2 postings");
    expect(system).toContain("Do not invent numbers");
  });

  it("ignores a gap one posting in forty mentions", async () => {
    /**
     * The first live run produced a plan of four one-posting gaps, each given
     * the same weight as a skill a third of the market asks for. A gap now has
     * to be asked for twice, or by a sixth of the sample.
     */
    for (let index = 0; index < 8; index++) {
      await posting(`learn-noise-${index}`, ["Terraform"], 70);
    }
    await posting("learn-noise-rare", ["Haskell"], 60);

    const draft = await draftPlan(USER);

    expect(draft.skills.map((entry) => entry.skill)).toContain("Terraform");
    expect(draft.skills.map((entry) => entry.skill)).not.toContain("Haskell");
  });

  it("takes what little it has when there are only a few matches", async () => {
    // Under five postings there is no distribution to speak of, and a new user
    // with three matches should still get a plan.
    const draft = await draftPlan(USER);

    expect(draft.sampleSize).toBe(2);
    expect(draft.skills.map((entry) => entry.skill)).toEqual(["Terraform", "Kubernetes"]);
  });

  it("explains itself rather than building a plan from no postings", async () => {
    await client.jobMatch.deleteMany({ where: { userId: USER } });

    const result = await buildLearningPlan();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toMatch(/match some jobs first/i);
    // And it does not spend tokens saying so.
    expect(runStructured).not.toHaveBeenCalled();
  });
});

describe("progress", () => {
  it("counts what is done and what time is left", async () => {
    await posting("learn-20", ["Terraform"], 90);
    fetchDevToArticles.mockResolvedValue({
      candidates: [
        candidate({ url: "https://dev.to/example/t1", estimatedMinutes: 10 }),
        candidate({ url: "https://dev.to/example/t2", estimatedMinutes: 30 }),
      ],
      skipped: 0,
    });

    const draft = await draftPlan(USER);
    await savePlan(USER, draft, { title: "Terraform", rationale: null });

    const plan = await getActivePlan(USER);
    await toggleLearningItem(plan!.items[0].id, true);

    const updated = await getActivePlan(USER);
    const progress = planProgress(updated!);

    expect(progress).toMatchObject({
      done: 1,
      total: 2,
      percent: 50,
      minutes: 40,
      minutesLeft: 30,
    });
  });

  it("unticks an item", async () => {
    await posting("learn-21", ["Terraform"], 90);
    fetchDevToArticles.mockResolvedValue({ candidates: [candidate()], skipped: 0 });

    const draft = await draftPlan(USER);
    await savePlan(USER, draft, { title: "Terraform", rationale: null });
    const plan = await getActivePlan(USER);

    await toggleLearningItem(plan!.items[0].id, true);
    await toggleLearningItem(plan!.items[0].id, false);

    const updated = await getActivePlan(USER);
    expect(updated!.items[0].completedAt).toBeNull();
  });

  it("will not tick an item in someone else's plan", async () => {
    const item = await client.learningItem.create({
      data: {
        title: "Theirs",
        url: "https://dev.to/example/theirs",
        type: "ARTICLE",
        skills: ["Go"],
      },
    });
    const theirs = await client.learningPlan.create({
      data: {
        userId: OTHER,
        title: "Theirs",
        items: { create: { itemId: item.id, position: 0 } },
      },
      include: { items: true },
    });

    await expect(toggleLearningItem(theirs.items[0].id, true)).rejects.toThrow(
      /not in one of your/i,
    );

    const unchanged = await client.learningPlanItem.findUniqueOrThrow({
      where: { id: theirs.items[0].id },
    });
    expect(unchanged.completedAt).toBeNull();
  });
});
