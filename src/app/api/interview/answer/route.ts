import { AiError } from "@/server/ai/errors";
import { AUDIO_LIMITS } from "@/server/ai/models";
import { getCurrentUser } from "@/server/auth/require-user";
import { InterviewStateError, answerTurn } from "@/server/interview/session";
import { log } from "@/lib/logger";

/**
 * One answer in a spoken interview: audio in, the next question out.
 *
 * A route handler rather than a server action because the payload is a
 * recording. An action would mean encoding the blob into FormData against the
 * action body-size limit, and would give the client no way to abort a slow
 * transcription — on a bad connection, aborting is exactly what the user wants
 * to do, and the whole turn is idempotent from their side until it returns.
 *
 * `force-dynamic` because nothing about this is cacheable, and `maxDuration`
 * because a turn is three provider calls in sequence: transcribe, then grade
 * and ask, with the grading model being the slow one.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const logger = log("interview:answer");

/**
 * Container formats a browser will hand us from MediaRecorder, plus wav for a
 * client that encodes its own. An allowlist rather than a pass-through: the
 * value lands in a provider request, and "whatever the client said" is not a
 * media type.
 */
const ACCEPTED_AUDIO = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/aac",
]);

/** Strips the codecs parameter: `audio/webm;codecs=opus` -> `audio/webm`. */
function baseMediaType(value: string): string {
  return value.split(";")[0]!.trim().toLowerCase();
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  /**
   * Checked before the body is read. FormData parsing buffers the whole upload
   * in memory, so a length check afterwards would already have paid for the
   * attack it is meant to prevent. The multiplier is slack for multipart
   * framing; the real cap is enforced again on the decoded bytes.
   */
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > AUDIO_LIMITS.maxAnswerBytes * 1.5) {
    return Response.json({ error: "That recording is too long." }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Malformed upload." }, { status: 400 });
  }

  const sessionId = form.get("sessionId");
  if (typeof sessionId !== "string" || !sessionId) {
    return Response.json({ error: "Missing sessionId." }, { status: 400 });
  }

  const audio = form.get("audio");
  const text = form.get("text");
  const audioMsRaw = form.get("audioMs");
  const audioMs = typeof audioMsRaw === "string" ? Number.parseInt(audioMsRaw, 10) : NaN;

  try {
    // --- the typed path ---------------------------------------------------
    if (!(audio instanceof Blob)) {
      if (typeof text !== "string" || !text.trim()) {
        return Response.json({ error: "Send either a recording or text." }, { status: 400 });
      }

      const result = await answerTurn({ userId: user.id, sessionId, text });
      return Response.json(serialise(result));
    }

    // --- the spoken path --------------------------------------------------
    const mediaType = baseMediaType(audio.type || "audio/webm");
    if (!ACCEPTED_AUDIO.has(mediaType)) {
      return Response.json({ error: `Unsupported audio format: ${mediaType}` }, { status: 415 });
    }
    if (audio.size > AUDIO_LIMITS.maxAnswerBytes) {
      return Response.json({ error: "That recording is too long." }, { status: 413 });
    }

    const bytes = new Uint8Array(await audio.arrayBuffer());

    const result = await answerTurn({
      userId: user.id,
      sessionId,
      audio: { bytes, mediaType },
      // Display only. The charge is computed from the upload's own length and
      // reconciled against what Whisper reports it decoded.
      audioMs: Number.isFinite(audioMs) && audioMs > 0 ? audioMs : undefined,
    });

    return Response.json(serialise(result));
  } catch (error) {
    if (error instanceof InterviewStateError) {
      // The session is in a state this answer cannot apply to — finished, or
      // waiting on a turn that failed halfway. The client reloads.
      return Response.json({ error: error.message, recover: true }, { status: 409 });
    }

    if (error instanceof AiError) {
      logger.info({ code: error.code, sessionId }, "interview turn failed");
      return Response.json(
        { error: error.userMessage, code: error.code },
        { status: statusFor(error) },
      );
    }

    logger.error(
      { err: error instanceof Error ? error.stack : String(error), sessionId },
      "interview turn failed unexpectedly",
    );
    return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

function statusFor(error: AiError): number {
  switch (error.code) {
    case "QUOTA_EXCEEDED":
      return 429;
    case "NO_PROVIDER":
      return 503;
    case "INPUT_BLOCKED":
    case "OUTPUT_BLOCKED":
      return 422;
    case "TIMEOUT":
      return 504;
    default:
      return 502;
  }
}

/**
 * Dates do not survive `Response.json` as Dates, and the client only needs the
 * turns and the two flags that drive the UI — not the whole session view with
 * its citations repeated on every turn.
 */
function serialise(result: Awaited<ReturnType<typeof answerTurn>>) {
  return {
    transcript: result.transcript,
    nextQuestion: result.nextQuestion,
    turns: result.session.turns,
    questionNumber: result.session.questionNumber,
    plannedTurns: result.session.plannedTurns,
    readyToFinish: result.session.readyToFinish,
  };
}
