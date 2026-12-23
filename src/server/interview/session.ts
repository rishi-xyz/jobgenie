import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { Difficulty, QuizCategory } from "@/generated/prisma/enums";
import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import { capLength } from "@/server/ai/guardrails";
import { INPUT_LIMITS } from "@/server/ai/models";
import {
  buildOpeningPrompt,
  buildReportPrompt,
  buildResumeOpeningPrompt,
  buildTurnPrompt,
  interviewReportSchema,
  interviewTurnSchema,
  openingQuestionSchema,
  resumeOpeningSchema,
  PROMPT_VERSION,
  REPORT_PROMPT_VERSION,
  type InterviewHistoryTurn,
} from "@/server/ai/prompts/interview";
import { transcribeAnswer } from "@/server/ai/speech";
import { runStructured } from "@/server/ai/run";
import { EMPTY_GROUNDING, groundInterview, type Citation } from "@/server/rag/ground";

const logger = log("interview-session");

/**
 * A spoken interview, as state.
 *
 * The session is the unit of consistency here, and the reason is the model's
 * memory: it has none. Every turn re-sends the transcript, so the transcript
 * must be complete and correctly ordered in the database before the next
 * question is asked, or the interviewer will contradict itself — ask again
 * what it just asked, or grade an answer that is no longer the latest one.
 *
 * Hence the shape of `answerTurn`: the candidate's turn is committed *before*
 * the model call that depends on it, not alongside it. A session that dies
 * between those two points is left with an un-graded answer, which the UI can
 * recover from by asking again. The reverse order would lose the answer
 * entirely and ask the next question as if nothing had been said.
 *
 * `plannedTurns` is a bound, not a promise: the session can be ended early at
 * any point and still produce a report over the turns that happened.
 */

/** How many questions a session runs to unless asked for otherwise. */
export const DEFAULT_PLANNED_TURNS = 5;
export const MAX_PLANNED_TURNS = 8;

export type InterviewTurnView = {
  id: string;
  position: number;
  role: "INTERVIEWER" | "CANDIDATE";
  text: string;
  audioMs: number | null;
  score: number | null;
  feedback: string | null;
  missed: string[];
};

export type InterviewSessionView = {
  id: string;
  role: string;
  category: QuizCategory;
  difficulty: Difficulty;
  status: "ACTIVE" | "COMPLETED" | "ABANDONED";
  plannedTurns: number;
  jobId: string | null;
  jobTitle: string | null;
  fromResume: boolean;
  turns: InterviewTurnView[];
  citations: Citation[];
  overallScore: number | null;
  verdict: string | null;
  strengths: string[];
  improvements: string[];
  startedAt: Date;
  endedAt: Date | null;
  /** 1-based number of the question now being answered. */
  questionNumber: number;
  /** True once the planned questions have all been asked and answered. */
  readyToFinish: boolean;
};

const TURN_SELECT = {
  id: true,
  position: true,
  role: true,
  text: true,
  audioMs: true,
  score: true,
  feedback: true,
  missed: true,
} satisfies Prisma.InterviewTurnSelect;

const SESSION_INCLUDE = {
  turns: { select: TURN_SELECT, orderBy: { position: "asc" } },
  job: { select: { title: true } },
} satisfies Prisma.InterviewSessionInclude;

type SessionRow = Prisma.InterviewSessionGetPayload<{ include: typeof SESSION_INCLUDE }>;

export function toSessionView(row: SessionRow): InterviewSessionView {
  const turns: InterviewTurnView[] = row.turns.map((turn) => ({
    id: turn.id,
    position: turn.position,
    role: turn.role,
    text: turn.text,
    audioMs: turn.audioMs,
    score: turn.score,
    feedback: turn.feedback,
    missed: turn.missed,
  }));

  const answered = turns.filter((turn) => turn.role === "CANDIDATE").length;

  return {
    id: row.id,
    role: row.role,
    category: row.category,
    difficulty: row.difficulty,
    status: row.status,
    plannedTurns: row.plannedTurns,
    jobId: row.jobId,
    jobTitle: row.job?.title ?? null,
    fromResume: row.fromResume,
    turns,
    citations: parseCitations(row.citations),
    overallScore: row.overallScore,
    verdict: row.verdict,
    strengths: row.strengths,
    improvements: row.improvements,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    questionNumber: Math.min(answered + 1, row.plannedTurns),
    readyToFinish: answered >= row.plannedTurns,
  };
}

/**
 * Citations are stored as Json because they are a denormalised snapshot of a
 * retrieval, not a relation — the chunks they name can be re-indexed or pruned
 * and the session should still show what it was grounded in at the time.
 */
function parseCitations(value: Prisma.JsonValue | null): Citation[] {
  if (!Array.isArray(value)) return [];
  return value as unknown as Citation[];
}

export async function startSession(input: {
  userId: string;
  role: string;
  category: QuizCategory;
  difficulty: Difficulty;
  jobId: string | null;
  plannedTurns?: number;
  industry: string | null;
  industrySlug: string | null;
  skills: string[];
  /** An uploaded resume's text, contact details already removed. Never stored. */
  resume?: string;
}): Promise<InterviewSessionView> {
  const plannedTurns = Math.min(
    Math.max(input.plannedTurns ?? DEFAULT_PLANNED_TURNS, 2),
    MAX_PLANNED_TURNS,
  );

  /**
   * Grounded once, at the start, and the citations are then stored on the
   * session. Retrieving again on every turn would spend an embedding call and
   * a reranker call per question for passages that have not changed — the job
   * posting is the same document all the way through.
   */
  const grounding =
    input.resume && !input.jobId
      ? // The resume is what these questions are about; industry news is not.
        EMPTY_GROUNDING
      : await groundInterview({
          userId: input.userId,
          industry: input.industry,
          skills: input.skills,
          jobId: input.jobId,
          industrySlug: input.industrySlug,
        });

  const context = grounding.excerpts.length ? grounding.excerpts.join("\n\n---\n\n") : undefined;

  const setup = {
    role: input.role,
    category: input.category,
    difficulty: input.difficulty,
    plannedTurns,
    context,
  };

  let question: string;
  let focus: string[] = [];
  let model: string;
  if (input.resume) {
    /**
     * The one call that sees the resume. It asks the first question and notes
     * what the others should be about, so no later turn needs the document and
     * there is nothing to keep it for.
     */
    const { system, prompt, schemaName, schemaDescription } = buildResumeOpeningPrompt({
      ...setup,
      resume: input.resume,
    });
    const result = await runStructured({
      userId: input.userId,
      feature: "INTERVIEW_TURN",
      schema: resumeOpeningSchema,
      system,
      prompt,
      schemaName,
      schemaDescription,
      moderate: true,
      ownKeyOnly: true,
    });
    ({ question, focus } = result.object);
    model = result.model;
  } else {
    const { system, prompt, schemaName, schemaDescription } = buildOpeningPrompt(setup);
    const result = await runStructured({
      userId: input.userId,
      feature: "INTERVIEW_TURN",
      schema: openingQuestionSchema,
      system,
      prompt,
      schemaName,
      schemaDescription,
    });
    question = result.object.question;
    model = result.model;
  }

  const created = await client.interviewSession.create({
    data: {
      userId: input.userId,
      jobId: input.jobId,
      role: input.role,
      category: input.category,
      difficulty: input.difficulty,
      plannedTurns,
      model,
      promptVersion: PROMPT_VERSION,
      fromResume: input.resume !== undefined,
      focus,
      citations: grounding.citations as unknown as Prisma.InputJsonValue,
      turns: {
        create: {
          position: 0,
          role: "INTERVIEWER",
          text: question,
        },
      },
    },
    include: SESSION_INCLUDE,
  });

  logger.info(
    { sessionId: created.id, userId: input.userId, plannedTurns },
    "interview session started",
  );
  return toSessionView(created);
}

/** Loads a session, enforcing ownership. Returns null when it is not theirs. */
export async function loadSession(
  userId: string,
  sessionId: string,
): Promise<InterviewSessionView | null> {
  const row = await client.interviewSession.findFirst({
    where: { id: sessionId, userId },
    include: SESSION_INCLUDE,
  });
  return row ? toSessionView(row) : null;
}

/** The most recent unfinished session, for "resume where you left off". */
export async function activeSession(userId: string): Promise<InterviewSessionView | null> {
  const row = await client.interviewSession.findFirst({
    where: { userId, status: "ACTIVE" },
    include: SESSION_INCLUDE,
    orderBy: { startedAt: "desc" },
  });
  return row ? toSessionView(row) : null;
}

export async function listSessions(userId: string, limit = 10) {
  return client.interviewSession.findMany({
    where: { userId, status: { not: "ABANDONED" } },
    select: {
      id: true,
      role: true,
      category: true,
      difficulty: true,
      status: true,
      fromResume: true,
      overallScore: true,
      startedAt: true,
      endedAt: true,
      _count: { select: { turns: true } },
    },
    orderBy: { startedAt: "desc" },
    take: limit,
  });
}

export class InterviewStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InterviewStateError";
  }
}

export type AnsweredTurn = {
  session: InterviewSessionView;
  /** What the candidate was heard to say, so the UI can show it back. */
  transcript: string;
  /** Null when the session's planned questions are done. */
  nextQuestion: string | null;
};

/**
 * Records one answer and produces the next question.
 *
 * Either an `audio` recording or already-typed `text` — the typed path is not
 * a lesser fallback but the one that works when a microphone is denied,
 * broken, or in a shared office, and it skips the transcription charge
 * entirely.
 */
export async function answerTurn(input: {
  userId: string;
  sessionId: string;
  audio?: { bytes: Uint8Array; mediaType: string };
  text?: string;
  /** Client-reported, for display only; never used to compute a charge. */
  audioMs?: number;
}): Promise<AnsweredTurn> {
  const row = await client.interviewSession.findFirst({
    where: { id: input.sessionId, userId: input.userId },
    include: SESSION_INCLUDE,
  });
  if (!row) throw new InterviewStateError("No such interview session.");
  if (row.status !== "ACTIVE") {
    throw new InterviewStateError("This interview has already finished.");
  }

  const session = toSessionView(row);
  const last = session.turns.at(-1);
  if (!last || last.role !== "INTERVIEWER") {
    // The previous call committed an answer and then failed before asking the
    // next question. Re-answering would stack two candidate turns in a row and
    // the transcript would stop making sense.
    throw new InterviewStateError(
      "The last answer is still being processed. Reload the page to continue.",
    );
  }

  // --- what the candidate said ------------------------------------------
  let transcript: string;
  if (input.audio) {
    const transcribed = await transcribeAnswer({
      userId: input.userId,
      audio: input.audio.bytes,
      mediaType: input.audio.mediaType,
    });
    transcript = transcribed.text;
  } else {
    const typed = capLength((input.text ?? "").trim(), INPUT_LIMITS.freeText);
    if (!typed.text) throw new InterviewStateError("There was no answer to record.");
    transcript = typed.text;
  }

  /**
   * Committed before the model call that reads it. If the generation fails,
   * the answer survives and the session is recoverable; the other order would
   * discard what the user said in order to preserve an interviewer turn that
   * is worth nothing without it.
   */
  const candidateTurn = await client.interviewTurn.create({
    data: {
      sessionId: session.id,
      position: last.position + 1,
      role: "CANDIDATE",
      text: transcript,
      audioMs: input.audioMs ?? null,
    },
    select: TURN_SELECT,
  });

  const history: InterviewHistoryTurn[] = [
    ...session.turns.map((turn) => ({ role: turn.role, text: turn.text })),
    { role: "CANDIDATE" as const, text: transcript },
  ];

  const answered = session.turns.filter((turn) => turn.role === "CANDIDATE").length + 1;
  const isLastAnswer = answered >= session.plannedTurns;

  const context = session.citations.length
    ? session.citations.map((citation) => `[${citation.marker}] ${citation.title}`).join("\n")
    : undefined;

  const { system, prompt, schemaName, schemaDescription } = buildTurnPrompt({
    role: session.role,
    category: session.category,
    difficulty: session.difficulty,
    history,
    questionNumber: answered + 1,
    plannedTurns: session.plannedTurns,
    context,
    focus: row.focus,
  });

  const result = await runStructured({
    userId: input.userId,
    feature: "INTERVIEW_TURN",
    schema: interviewTurnSchema,
    system,
    prompt,
    schemaName,
    schemaDescription,
  });

  const { evaluation, question } = result.object;

  /**
   * The grade and the next question land in one transaction. A half-applied
   * turn — an answer graded but no question asked, or a question asked with
   * the grade lost — is the state `answerTurn` refuses to start from, so it
   * must not be a state this function can leave behind.
   *
   * On the final answer the question is still generated (the prompt is one
   * call for both) but deliberately not stored: nothing will ever ask it, and
   * a trailing unanswered question would make the transcript read as if the
   * candidate walked out.
   */
  const updated = await client.$transaction(async (tx) => {
    await tx.interviewTurn.update({
      where: { id: candidateTurn.id },
      data: {
        score: evaluation.score,
        feedback: evaluation.feedback,
        missed: evaluation.missed,
      },
    });

    if (!isLastAnswer) {
      await tx.interviewTurn.create({
        data: {
          sessionId: session.id,
          position: candidateTurn.position + 1,
          role: "INTERVIEWER",
          text: question,
        },
      });
    }

    return tx.interviewSession.findUniqueOrThrow({
      where: { id: session.id },
      include: SESSION_INCLUDE,
    });
  });

  return {
    session: toSessionView(updated),
    transcript,
    nextQuestion: isLastAnswer ? null : question,
  };
}

/**
 * Ends a session and writes the debrief.
 *
 * Idempotent: a session already COMPLETED returns its stored report rather
 * than paying for a second one. The finish button is the most likely thing in
 * the whole flow to be double-clicked.
 */
export async function finishSession(input: {
  userId: string;
  sessionId: string;
}): Promise<InterviewSessionView> {
  const row = await client.interviewSession.findFirst({
    where: { id: input.sessionId, userId: input.userId },
    include: SESSION_INCLUDE,
  });
  if (!row) throw new InterviewStateError("No such interview session.");

  const session = toSessionView(row);
  if (session.status === "COMPLETED") return session;

  const answers = session.turns.filter((turn) => turn.role === "CANDIDATE");
  if (answers.length === 0) {
    // Nothing was said, so there is nothing to report on. Closed rather than
    // completed, and not billed for a report over an empty transcript.
    const abandoned = await client.interviewSession.update({
      where: { id: session.id },
      data: { status: "ABANDONED", endedAt: new Date(), focus: [] },
      include: SESSION_INCLUDE,
    });
    return toSessionView(abandoned);
  }

  const history: InterviewHistoryTurn[] = session.turns.map((turn) => ({
    role: turn.role,
    text: turn.text,
  }));

  const { system, prompt, schemaName, schemaDescription } = buildReportPrompt({
    role: session.role,
    category: session.category,
    difficulty: session.difficulty,
    history,
    scores: answers
      .map((answer) => answer.score)
      .filter((score): score is number => score !== null),
  });

  const result = await runStructured({
    userId: input.userId,
    feature: "INTERVIEW_REPORT",
    schema: interviewReportSchema,
    system,
    prompt,
    schemaName,
    schemaDescription,
  });

  const completed = await client.interviewSession.update({
    where: { id: session.id },
    data: {
      status: "COMPLETED",
      endedAt: new Date(),
      // Taken from a resume, and of no use once the questions are asked.
      focus: [],
      overallScore: result.object.overallScore,
      verdict: result.object.verdict,
      strengths: result.object.strengths,
      improvements: result.object.improvements,
      promptVersion: REPORT_PROMPT_VERSION,
    },
    include: SESSION_INCLUDE,
  });

  logger.info(
    { sessionId: session.id, score: result.object.overallScore, answers: answers.length },
    "interview session completed",
  );
  return toSessionView(completed);
}

/** Abandons a session without writing a report, for an explicit "discard". */
export async function abandonSession(userId: string, sessionId: string): Promise<void> {
  await client.interviewSession.updateMany({
    where: { id: sessionId, userId, status: "ACTIVE" },
    data: { status: "ABANDONED", endedAt: new Date(), focus: [] },
  });
}

/**
 * Sweeps sessions whose tab was closed mid-answer.
 *
 * Without this they stay ACTIVE forever and `activeSession` keeps offering a
 * three-week-old conversation as "resume where you left off". An hour is long
 * enough that nobody loses a session they are still thinking about, and short
 * enough that the offer is never stale.
 */
export async function sweepStaleSessions(options?: { olderThanMs?: number }): Promise<{
  abandoned: number;
}> {
  const cutoff = new Date(Date.now() - (options?.olderThanMs ?? 60 * 60_000));

  const { count } = await client.interviewSession.updateMany({
    where: { status: "ACTIVE", updatedAt: { lt: cutoff } },
    data: { status: "ABANDONED", endedAt: new Date(), focus: [] },
  });

  if (count > 0) logger.info({ abandoned: count }, "swept stale interview sessions");
  return { abandoned: count };
}
