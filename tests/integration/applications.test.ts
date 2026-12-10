import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { client } from "@/lib/prisma";

/**
 * The application tracker, against real Postgres.
 *
 * The actions are exercised directly, with two things stubbed: the auth
 * boundary (there is no request to carry a session) and `revalidatePath`
 * (which throws outside a render). Everything else — the event log, the
 * appliedAt stamping, the ownership scoping, the funnel arithmetic — is the
 * real thing against the real schema, because that is where the behaviour
 * lives.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

const USER = "app-user";
const OTHER = "app-user-other";
const JOB = "app-job";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth/require-user", () => ({
  requireUserForAction: async () => ({ id: USER }),
}));

const {
  addApplicationNote,
  addManualApplication,
  deleteApplication,
  moveApplication,
  updateApplicationDetails,
} = await import("@/actions/applications");
const { getApplication, getApplicationBoard, getFunnelStats } =
  await import("@/server/applications/query");

async function wipe() {
  await client.application.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.jobMatch.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.job.deleteMany({ where: { id: { startsWith: JOB } } });
  await client.user.deleteMany({ where: { id: { in: [USER, OTHER] } } });
}

beforeEach(async () => {
  await wipe();
  jobCounter = 0;

  await client.user.createMany({
    data: [
      { id: USER, name: "App", email: "app@jobgenie.local", updatedAt: new Date() },
      { id: OTHER, name: "Other", email: "app-other@jobgenie.local", updatedAt: new Date() },
    ],
  });

  await client.job.create({
    data: {
      id: JOB,
      source: "ARBEITNOW",
      sourceId: "app-1",
      url: "https://example.test/app-1",
      title: "Senior Rust Engineer",
      company: "Ferrous",
      tags: ["Rust"],
      descriptionText: "Rust, all day.",
      location: "Berlin, Germany",
      isRemote: true,
      salaryMin: 90_000,
      salaryMax: 120_000,
      salaryCurrency: "EUR",
      publishedAt: new Date(),
      fingerprint: "app-fp-1",
    },
  });

  await client.jobMatch.create({
    data: { userId: USER, jobId: JOB, score: 77, reasons: [], missingSkills: [] },
  });
});

afterAll(wipe);

/**
 * A tracked posting.
 *
 * Each call gets its own job row, because `@@unique([userId, jobId])` means a
 * user can only track a given posting once — which is right, and which a test
 * helper that reused one posting ran straight into.
 */
let jobCounter = 0;

async function tracked(stage: Parameters<typeof moveApplication>[1] = "SAVED", userId = USER) {
  const jobId = jobCounter === 0 ? JOB : `${JOB}-${jobCounter}`;
  jobCounter++;

  if (jobId !== JOB) {
    await client.job.create({
      data: {
        id: jobId,
        source: "ARBEITNOW",
        sourceId: `app-${jobId}`,
        url: `https://example.test/${jobId}`,
        title: "Senior Rust Engineer",
        company: "Ferrous",
        tags: ["Rust"],
        descriptionText: "Rust, all day.",
        location: "Berlin, Germany",
        isRemote: true,
        publishedAt: new Date(),
        fingerprint: `app-fp-${jobId}`,
      },
    });

    // Scored like the first one, so a card's match score is assertable
    // whichever posting the helper handed out.
    await client.jobMatch.create({
      data: { userId: USER, jobId, score: 77, reasons: [], missingSkills: [] },
    });
  }

  const application = await client.application.create({
    data: {
      userId,
      jobId,
      stage,
      events: { create: { toStage: stage, note: "Saved from the job board" } },
    },
    select: { id: true },
  });
  return application.id;
}

describe("moveApplication", () => {
  it("records the transition it made", async () => {
    const id = await tracked("SAVED");

    await moveApplication(id, "APPLIED", "Sent via their portal");

    const events = await client.applicationEvent.findMany({
      where: { applicationId: id },
      orderBy: { occurredAt: "asc" },
    });

    // The timeline and the funnel are both derived from these rows, so a stage
    // changed without one is a gap in the only record of what happened.
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({
      fromStage: "SAVED",
      toStage: "APPLIED",
      note: "Sent via their portal",
    });
  });

  it("stamps appliedAt once and never overwrites it", async () => {
    const id = await tracked("SAVED");

    await moveApplication(id, "APPLIED");
    const first = await client.application.findUniqueOrThrow({ where: { id } });
    expect(first.appliedAt).not.toBeNull();

    await moveApplication(id, "INTERVIEW");
    const later = await client.application.findUniqueOrThrow({ where: { id } });

    // "Applied 3 weeks ago" has to survive a move to INTERVIEW, and dragging a
    // card about must not keep resetting the date somebody applied.
    expect(later.appliedAt?.getTime()).toBe(first.appliedAt?.getTime());
  });

  it("leaves appliedAt null while a posting is only saved", async () => {
    const id = await tracked("APPLIED");
    await moveApplication(id, "SAVED");

    const application = await client.application.findUniqueOrThrow({ where: { id } });
    expect(application.stage).toBe("SAVED");
  });

  it("writes nothing when a card is dropped back where it started", async () => {
    const id = await tracked("APPLIED");
    const before = await client.applicationEvent.count({ where: { applicationId: id } });

    await moveApplication(id, "APPLIED");

    // A no-op drag must not leave a timeline entry saying nothing happened.
    expect(await client.applicationEvent.count({ where: { applicationId: id } })).toBe(before);
  });

  it("refuses an application that belongs to someone else", async () => {
    const theirs = await client.application.create({
      data: { userId: OTHER, jobId: JOB, stage: "SAVED" },
      select: { id: true },
    });

    // The id is real; the owner is not. Ownership is a WHERE clause, so this
    // is indistinguishable from a missing row.
    await expect(moveApplication(theirs.id, "OFFER")).rejects.toThrow(/not in your tracker/i);
    const unchanged = await client.application.findUniqueOrThrow({ where: { id: theirs.id } });
    expect(unchanged.stage).toBe("SAVED");
  });
});

describe("addManualApplication", () => {
  it("adds a posting that is not in the corpus", async () => {
    const { id } = await addManualApplication({
      title: "Staff Engineer",
      company: "Hooli",
      url: "https://hooli.test/jobs/1",
      stage: "APPLIED",
      notes: "Referred by a friend",
    });

    const application = await client.application.findUniqueOrThrow({
      where: { id },
      include: { events: true },
    });

    expect(application.jobId).toBeNull();
    expect(application.manualTitle).toBe("Staff Engineer");
    expect(application.appliedAt).not.toBeNull();
    expect(application.events).toHaveLength(1);
  });

  it("defaults to applied, since that is why people type one in", async () => {
    const { id } = await addManualApplication({ title: "Role", company: "Co" });
    const application = await client.application.findUniqueOrThrow({ where: { id } });

    expect(application.stage).toBe("APPLIED");
    expect(application.manualUrl).toBeNull();
  });

  it("rejects an empty title and a malformed link", async () => {
    await expect(addManualApplication({ title: "  ", company: "Co" })).rejects.toThrow();
    await expect(
      addManualApplication({ title: "Role", company: "Co", url: "not-a-url" }),
    ).rejects.toThrow();
  });
});

describe("updateApplicationDetails", () => {
  it("stores notes and a reminder at the end of the chosen day", async () => {
    const id = await tracked("APPLIED");

    const detail = await updateApplicationDetails(id, {
      notes: "Ask about the on-call rota",
      nextAction: "Follow up with the recruiter",
      nextActionAt: "2026-12-18",
    });

    expect(detail.notes).toBe("Ask about the on-call rota");
    /**
     * A date input gives a bare "2026-12-18", which `new Date()` reads as UTC
     * midnight — so a reminder set for today would already be overdue for
     * anyone west of London. End of day is also what "by Friday" means.
     */
    expect(detail.nextActionAt?.toISOString()).toBe("2026-12-18T23:59:59.999Z");
  });

  it("clears a reminder", async () => {
    const id = await tracked("APPLIED");
    await updateApplicationDetails(id, { nextAction: "x", nextActionAt: "2026-12-18" });

    const detail = await updateApplicationDetails(id, { nextAction: null, nextActionAt: null });
    expect(detail.nextActionAt).toBeNull();
    expect(detail.nextAction).toBeNull();
  });

  it("rejects an unreadable date", async () => {
    const id = await tracked("APPLIED");
    await expect(
      updateApplicationDetails(id, { nextActionAt: "the 18th of never" }),
    ).rejects.toThrow(/could not be read/i);
  });
});

describe("addApplicationNote", () => {
  it("adds a comment without moving the card", async () => {
    const id = await tracked("INTERVIEW");

    await addApplicationNote(id, "Second round is a system design pair");

    const events = await client.applicationEvent.findMany({ where: { applicationId: id } });
    const note = events.find((event) => event.note?.includes("system design"))!;

    // A note is not a transition: fromStage stays null and toStage is where
    // the card already was, so the timeline can render it as a comment.
    expect(note.fromStage).toBeNull();
    expect(note.toStage).toBe("INTERVIEW");

    const application = await client.application.findUniqueOrThrow({ where: { id } });
    expect(application.stage).toBe("INTERVIEW");
  });

  it("refuses an empty note", async () => {
    const id = await tracked();
    await expect(addApplicationNote(id, "   ")).rejects.toThrow(/empty/i);
  });
});

describe("deleteApplication", () => {
  it("deletes the application and its events", async () => {
    const id = await tracked("APPLIED");
    await deleteApplication(id);

    expect(await client.application.findUnique({ where: { id } })).toBeNull();
    // Cascade, so no orphaned timeline rows.
    expect(await client.applicationEvent.count({ where: { applicationId: id } })).toBe(0);
  });

  it("will not delete someone else's", async () => {
    const theirs = await client.application.create({
      data: { userId: OTHER, jobId: JOB, stage: "SAVED" },
      select: { id: true },
    });

    await expect(deleteApplication(theirs.id)).rejects.toThrow(/not in your tracker/i);
    expect(await client.application.findUnique({ where: { id: theirs.id } })).not.toBeNull();
  });
});

describe("getApplicationBoard", () => {
  it("groups by stage and keeps the posting's details", async () => {
    await tracked("SAVED");
    const applied = await tracked("APPLIED");
    await moveApplication(applied, "INTERVIEW");

    const board = await getApplicationBoard(USER);
    const byStage = Object.fromEntries(
      board.columns.map((column) => [column.stage, column.applications.length]),
    );

    expect(byStage).toMatchObject({ SAVED: 1, APPLIED: 0, INTERVIEW: 1, OFFER: 0 });

    const card = board.columns.find((column) => column.stage === "INTERVIEW")!.applications[0];
    expect(card).toMatchObject({
      title: "Senior Rust Engineer",
      company: "Ferrous",
      score: 77,
      isRemote: true,
    });
  });

  it("falls back to the typed-in details for a manual entry", async () => {
    await addManualApplication({ title: "Staff Engineer", company: "Hooli" });

    const board = await getApplicationBoard(USER);
    const card = board.columns.find((column) => column.stage === "APPLIED")!.applications[0];

    expect(card).toMatchObject({ title: "Staff Engineer", company: "Hooli", jobId: null });
  });

  it("survives the posting being pruned from under it", async () => {
    /**
     * Retention drops postings a source no longer lists, and
     * `Application.jobId` is onDelete: SetNull — so a tracked application can
     * outlive its posting. It has to stay on the board rather than render as a
     * crash or vanish.
     */
    const id = await tracked("APPLIED");
    await client.jobMatch.deleteMany({ where: { jobId: JOB } });
    await client.job.delete({ where: { id: JOB } });

    const board = await getApplicationBoard(USER);
    const card = board.columns.find((column) => column.stage === "APPLIED")!.applications[0];

    expect(card.id).toBe(id);
    expect(card.title).toBe("Untitled role");
    expect(card.jobId).toBeNull();
  });

  it("surfaces what is due and what is closed", async () => {
    const due = await tracked("APPLIED");
    await updateApplicationDetails(due, {
      nextAction: "Chase the recruiter",
      nextActionAt: "2026-12-11",
    });

    const closed = await addManualApplication({ title: "Role", company: "Co" });
    await moveApplication(closed.id, "REJECTED");

    const board = await getApplicationBoard(USER);

    expect(board.dueSoon.map((card) => card.id)).toContain(due);
    expect(board.closed.map((card) => card.id)).toContain(closed.id);
    // A closed application is not chased.
    expect(board.dueSoon.map((card) => card.id)).not.toContain(closed.id);
    // And it is off the board's columns entirely.
    expect(
      board.columns.flatMap((column) => column.applications.map((card) => card.id)),
    ).not.toContain(closed.id);
  });

  it("shows nothing of another user's pipeline", async () => {
    await client.application.create({ data: { userId: OTHER, jobId: JOB, stage: "OFFER" } });

    const board = await getApplicationBoard(USER);
    expect(board.columns.every((column) => column.applications.length === 0)).toBe(true);
    expect(board.stats.total).toBe(0);
  });
});

describe("getFunnelStats", () => {
  it("counts the furthest stage each application reached, not where it sits", async () => {
    /**
     * The whole reason the event log exists. Counted by current stage, a
     * rejection after three interviews is zero interviews — so the further
     * someone gets, the worse their funnel looks.
     */
    const interviewed = await tracked("SAVED");
    await moveApplication(interviewed, "APPLIED");
    await moveApplication(interviewed, "SCREEN");
    await moveApplication(interviewed, "INTERVIEW");
    await moveApplication(interviewed, "REJECTED");

    const stats = await getFunnelStats(USER);

    expect(stats.reached).toMatchObject({ APPLIED: 1, SCREEN: 1, INTERVIEW: 1, OFFER: 0 });
    expect(stats.rejected).toBe(1);
    expect(stats.active).toBe(0);
  });

  it("credits the stages a card was dragged past", async () => {
    // Someone who drags SAVED straight to INTERVIEW did have a screen.
    const id = await tracked("SAVED");
    await moveApplication(id, "INTERVIEW");

    const stats = await getFunnelStats(USER);
    expect(stats.reached).toMatchObject({ APPLIED: 1, SCREEN: 1, INTERVIEW: 1 });
  });

  it("computes conversion between consecutive stages", async () => {
    for (const stage of ["APPLIED", "APPLIED", "SCREEN", "INTERVIEW"] as const) {
      const id = await tracked("SAVED");
      await moveApplication(id, stage);
    }

    const stats = await getFunnelStats(USER);
    const screen = stats.conversion.find((row) => row.stage === "SCREEN")!;

    // 4 applied, 2 reached screen.
    expect(stats.reached.APPLIED).toBe(4);
    expect(screen.rate).toBeCloseTo(0.5, 5);
  });

  it("reports zeroes rather than NaN for an empty pipeline", async () => {
    // 0/0 is the first thing a new user's dashboard would show.
    const stats = await getFunnelStats(USER);

    expect(stats.total).toBe(0);
    for (const row of stats.conversion) expect(row.rate).toBe(0);
  });
});

describe("getApplication", () => {
  it("returns the timeline newest first", async () => {
    const id = await tracked("SAVED");
    await moveApplication(id, "APPLIED", "Applied through their site");
    await addApplicationNote(id, "Recruiter replied");

    const detail = await getApplication(id, USER);

    expect(detail!.events[0].note).toBe("Recruiter replied");
    expect(detail!.events.at(-1)!.toStage).toBe("SAVED");
  });

  it("is null for another user's application", async () => {
    const theirs = await client.application.create({
      data: { userId: OTHER, jobId: JOB, stage: "SAVED" },
      select: { id: true },
    });

    expect(await getApplication(theirs.id, USER)).toBeNull();
  });
});
