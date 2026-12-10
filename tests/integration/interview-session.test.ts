import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { client } from "@/lib/prisma";

/**
 * A spoken interview's state machine, against real Postgres.
 *
 * The model and the transcription are stubbed; the ordering is not, and the
 * ordering is the whole point. Every turn re-sends the transcript to a model
 * with no memory, so the database is the conversation: if a turn lands out of
 * order, or an answer is lost because the generation that followed it failed,
 * the interviewer starts contradicting itself. Those are transaction
 * properties, so they are tested here rather than against a mock.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

const USER = "interview-user";
const OTHER = "interview-other";

const runStructured = vi.fn();
vi.mock("@/server/ai/run", () => ({ runStructured }));

const transcribeAnswer = vi.fn();
vi.mock("@/server/ai/speech", () => ({ transcribeAnswer }));

const groundInterview = vi.fn();
vi.mock("@/server/rag/ground", () => ({ groundInterview }));

const {
  DEFAULT_PLANNED_TURNS,
  InterviewStateError,
  activeSession,
  answerTurn,
  finishSession,
  loadSession,
  startSession,
  sweepStaleSessions,
} = await import("@/server/interview/session");

const SETUP = {
  userId: USER,
  role: "Platform Engineer",
  category: "TECHNICAL" as const,
  difficulty: "MEDIUM" as const,
  jobId: null,
  industry: "tech",
  industrySlug: "tech-software-development",
  skills: ["Postgres", "Kubernetes"],
};

/** Answers whichever prompt it is handed, by schema name. */
function stubModel() {
  let asked = 0;
  runStructured.mockImplementation(async ({ schemaName }: { schemaName: string }) => {
    if (schemaName === "InterviewOpeningQuestion") {
      return { object: { question: "Tell me about a system you have run." }, model: "stub" };
    }
    if (schemaName === "InterviewTurn") {
      asked += 1;
      return {
        object: {
          evaluation: {
            score: 60 + asked,
            feedback: "Good start, but you did not mention the failure mode.",
            missed: ["failure modes"],
          },
          question: `Follow-up number ${asked}.`,
        },
        model: "stub",
      };
    }
    return {
      object: {
        overallScore: 68,
        verdict: "x".repeat(60),
        strengths: ["Clear about trade-offs"],
        improvements: ["Name the failure mode first"],
      },
      model: "stub",
    };
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  stubModel();
  groundInterview.mockResolvedValue({ excerpts: [], citations: [], chunks: [], tokens: 0 });

  for (const id of [USER, OTHER]) {
    await client.user.upsert({
      where: { id },
      create: { id, name: "Interview Test", email: `${id}@jobgenie.local`, updatedAt: new Date() },
      update: {},
    });
  }
  await client.interviewSession.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
});

afterAll(async () => {
  await client.interviewSession.deleteMany({ where: { userId: { in: [USER, OTHER] } } });
  await client.user.deleteMany({ where: { id: { in: [USER, OTHER] } } });
});

/** Answers `count` questions by typing, which skips transcription. */
async function answer(sessionId: string, count: number) {
  let last;
  for (let index = 0; index < count; index += 1) {
    last = await answerTurn({
      userId: USER,
      sessionId,
      text: `This is answer number ${index + 1}, with enough words to be real.`,
    });
  }
  return last!;
}

describe("starting a session", () => {
  it("opens with one interviewer turn and nothing else", async () => {
    const session = await startSession(SETUP);

    expect(session.status).toBe("ACTIVE");
    expect(session.plannedTurns).toBe(DEFAULT_PLANNED_TURNS);
    expect(session.turns).toHaveLength(1);
    expect(session.turns[0]).toMatchObject({ position: 0, role: "INTERVIEWER" });
    expect(session.questionNumber).toBe(1);
    expect(session.readyToFinish).toBe(false);
  });

  it("grounds once and stores the citations on the session", async () => {
    groundInterview.mockResolvedValue({
      excerpts: ["[S1] Senior Platform Engineer\nRuns the estate."],
      citations: [
        {
          marker: "S1",
          chunkId: "c1",
          kind: "JOB",
          refId: "job-1",
          title: "Senior Platform Engineer",
          href: "/jobs/job-1",
          snippet: "Runs the estate.",
          score: 0.9,
        },
      ],
      chunks: [],
      tokens: 12,
    });

    const session = await startSession(SETUP);
    expect(session.citations).toHaveLength(1);
    expect(session.citations[0]!.title).toBe("Senior Platform Engineer");

    // Retrieval is paid for once per session, not once per question: the
    // posting and the resume are the same documents all the way through.
    await answer(session.id, 2);
    expect(groundInterview).toHaveBeenCalledTimes(1);
  });

  it("clamps the planned turns to something an allowance can pay for", async () => {
    const tooMany = await startSession({ ...SETUP, plannedTurns: 99 });
    expect(tooMany.plannedTurns).toBe(8);

    const tooFew = await startSession({ ...SETUP, plannedTurns: 1 });
    expect(tooFew.plannedTurns).toBe(2);
  });
});

describe("answering", () => {
  it("records the answer, its grade, and the next question in order", async () => {
    const session = await startSession(SETUP);
    const result = await answerTurn({
      userId: USER,
      sessionId: session.id,
      text: "I ran a Postgres cluster behind a connection pooler.",
    });

    expect(result.transcript).toContain("Postgres cluster");
    expect(result.nextQuestion).toBe("Follow-up number 1.");

    const positions = result.session.turns.map((turn) => [turn.position, turn.role]);
    expect(positions).toEqual([
      [0, "INTERVIEWER"],
      [1, "CANDIDATE"],
      [2, "INTERVIEWER"],
    ]);

    const graded = result.session.turns[1]!;
    expect(graded.score).toBe(61);
    expect(graded.feedback).toContain("failure mode");
    expect(graded.missed).toEqual(["failure modes"]);
  });

  it("transcribes a recording and keeps the spoken duration", async () => {
    transcribeAnswer.mockResolvedValue({
      text: "We sharded it by tenant.",
      model: "whisper",
      tokens: 40,
      seconds: 10,
    });

    const session = await startSession(SETUP);
    const result = await answerTurn({
      userId: USER,
      sessionId: session.id,
      audio: { bytes: new Uint8Array(30_000), mediaType: "audio/webm" },
      audioMs: 10_400,
    });

    expect(transcribeAnswer).toHaveBeenCalledOnce();
    expect(result.transcript).toBe("We sharded it by tenant.");
    expect(result.session.turns[1]!.audioMs).toBe(10_400);
  });

  it("keeps the answer when the generation that follows it fails", async () => {
    const session = await startSession(SETUP);
    runStructured.mockRejectedValueOnce(new Error("every provider failed"));

    await expect(
      answerTurn({ userId: USER, sessionId: session.id, text: "An answer worth keeping." }),
    ).rejects.toThrow("every provider failed");

    /**
     * The answer survives because it is committed before the model call that
     * reads it. Discarding it instead would throw away what the user said in
     * order to preserve an interviewer turn that is worth nothing without it.
     */
    const reloaded = await loadSession(USER, session.id);
    expect(reloaded!.turns).toHaveLength(2);
    expect(reloaded!.turns[1]).toMatchObject({ role: "CANDIDATE", score: null });
  });

  it("refuses to answer twice in a row, rather than corrupting the transcript", async () => {
    const session = await startSession(SETUP);
    runStructured.mockRejectedValueOnce(new Error("provider down"));
    await expect(
      answerTurn({ userId: USER, sessionId: session.id, text: "The first answer." }),
    ).rejects.toThrow();

    // The session now ends on a candidate turn. Accepting another answer would
    // stack two in a row and the transcript would stop making sense.
    await expect(
      answerTurn({ userId: USER, sessionId: session.id, text: "The second answer." }),
    ).rejects.toBeInstanceOf(InterviewStateError);
  });

  it("asks no trailing question after the final answer", async () => {
    const session = await startSession({ ...SETUP, plannedTurns: 2 });
    const result = await answer(session.id, 2);

    expect(result.nextQuestion).toBeNull();
    expect(result.session.readyToFinish).toBe(true);
    // A question nobody will ever answer would read as the candidate walking
    // out halfway through.
    expect(result.session.turns.at(-1)!.role).toBe("CANDIDATE");
  });

  it("belongs to its owner", async () => {
    const session = await startSession(SETUP);

    await expect(
      answerTurn({ userId: OTHER, sessionId: session.id, text: "Not my interview." }),
    ).rejects.toBeInstanceOf(InterviewStateError);
    expect(await loadSession(OTHER, session.id)).toBeNull();
  });

  it("rejects an empty typed answer", async () => {
    const session = await startSession(SETUP);
    await expect(
      answerTurn({ userId: USER, sessionId: session.id, text: "   " }),
    ).rejects.toBeInstanceOf(InterviewStateError);
  });
});

describe("finishing", () => {
  it("writes the debrief and closes the session", async () => {
    const session = await startSession({ ...SETUP, plannedTurns: 2 });
    await answer(session.id, 2);

    const finished = await finishSession({ userId: USER, sessionId: session.id });

    expect(finished.status).toBe("COMPLETED");
    expect(finished.overallScore).toBe(68);
    expect(finished.strengths).toEqual(["Clear about trade-offs"]);
    expect(finished.endedAt).toBeInstanceOf(Date);
  });

  it("is idempotent, because the finish button gets double-clicked", async () => {
    const session = await startSession({ ...SETUP, plannedTurns: 2 });
    await answer(session.id, 2);

    await finishSession({ userId: USER, sessionId: session.id });
    const callsAfterFirst = runStructured.mock.calls.length;

    const again = await finishSession({ userId: USER, sessionId: session.id });
    expect(again.overallScore).toBe(68);
    // The second press must not pay for a second report.
    expect(runStructured.mock.calls.length).toBe(callsAfterFirst);
  });

  it("can end early, on the answers given so far", async () => {
    const session = await startSession({ ...SETUP, plannedTurns: 8 });
    await answer(session.id, 1);

    const finished = await finishSession({ userId: USER, sessionId: session.id });
    expect(finished.status).toBe("COMPLETED");
    expect(finished.overallScore).toBe(68);
  });

  it("abandons an interview nobody answered, without paying for a report", async () => {
    const session = await startSession(SETUP);
    const callsBefore = runStructured.mock.calls.length;

    const finished = await finishSession({ userId: USER, sessionId: session.id });

    expect(finished.status).toBe("ABANDONED");
    expect(finished.overallScore).toBeNull();
    expect(runStructured.mock.calls.length).toBe(callsBefore);
  });

  it("refuses to answer a finished session", async () => {
    const session = await startSession({ ...SETUP, plannedTurns: 2 });
    await answer(session.id, 2);
    await finishSession({ userId: USER, sessionId: session.id });

    await expect(
      answerTurn({ userId: USER, sessionId: session.id, text: "One more thing." }),
    ).rejects.toBeInstanceOf(InterviewStateError);
  });
});

describe("resuming and sweeping", () => {
  it("offers the active session back", async () => {
    const started = await startSession(SETUP);
    const resumed = await activeSession(USER);
    expect(resumed!.id).toBe(started.id);
  });

  it("stops offering one that was finished", async () => {
    const session = await startSession({ ...SETUP, plannedTurns: 2 });
    await answer(session.id, 2);
    await finishSession({ userId: USER, sessionId: session.id });

    expect(await activeSession(USER)).toBeNull();
  });

  it("sweeps a session left open, and leaves a fresh one alone", async () => {
    const stale = await startSession(SETUP);
    await client.interviewSession.update({
      where: { id: stale.id },
      // `updatedAt` is @updatedAt, so it has to be written explicitly to
      // simulate a tab closed two hours ago.
      data: { updatedAt: new Date(Date.now() - 2 * 60 * 60_000) },
    });
    const fresh = await startSession({ ...SETUP, userId: OTHER });

    const { abandoned } = await sweepStaleSessions();

    expect(abandoned).toBeGreaterThanOrEqual(1);
    expect((await loadSession(USER, stale.id))!.status).toBe("ABANDONED");
    expect((await loadSession(OTHER, fresh.id))!.status).toBe("ACTIVE");
  });
});
