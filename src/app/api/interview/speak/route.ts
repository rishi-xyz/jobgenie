import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import { AiError } from "@/server/ai/errors";
import { speakQuestion } from "@/server/ai/speech";
import { getCurrentUser } from "@/server/auth/require-user";

/**
 * Speaks one interviewer turn.
 *
 * The request names a **turn**, never the text to say. That is the whole
 * security design of this endpoint: text-to-speech is the one AI call here
 * that would be useful to a stranger on its own, and an endpoint taking
 * arbitrary text would be a free synthesis API with someone else's quota
 * attached. Here the text can only ever be a question this app generated, in a
 * session belonging to the caller.
 *
 * Audio is returned as bytes rather than base64 in JSON, because base64 would
 * add a third to the size of every question for no benefit — and because the
 * client can then hand the response straight to an <audio> element.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const logger = log("interview:speak");

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Malformed request." }, { status: 400 });
  }

  const { turnId } = (body ?? {}) as { turnId?: unknown };
  if (typeof turnId !== "string" || !turnId) {
    return Response.json({ error: "Missing turnId." }, { status: 400 });
  }

  /**
   * Ownership is checked through the relation, in one query: a turn is
   * speakable only if its session belongs to the caller. Loading the turn and
   * then comparing ids in application code would be the same check with an
   * extra chance to forget it.
   */
  const turn = await client.interviewTurn.findFirst({
    where: { id: turnId, role: "INTERVIEWER", session: { userId: user.id } },
    select: { text: true },
  });
  if (!turn) return Response.json({ error: "No such question." }, { status: 404 });

  try {
    const spoken = await speakQuestion({ userId: user.id, text: turn.text });

    return new Response(spoken.audio as unknown as BodyInit, {
      headers: {
        "Content-Type": spoken.mediaType,
        "Content-Length": String(spoken.audio.byteLength),
        /**
         * Immutable and private: the words of a turn never change, so a client
         * that replays a question should use its own copy rather than paying
         * for synthesis again — but it is a recording of this user's interview
         * and must not sit in a shared cache.
         */
        "Cache-Control": "private, max-age=3600, immutable",
      },
    });
  } catch (error) {
    if (error instanceof AiError) {
      logger.info({ code: error.code, turnId }, "speech synthesis failed");
      /**
       * 503 for every AI failure here, including a spent quota. The client
       * treats any failure the same way — show the question as text and carry
       * on — so distinguishing them would only invite it to do something
       * clever with an error that is, by design, not fatal.
       */
      return Response.json({ error: error.userMessage, code: error.code }, { status: 503 });
    }

    logger.error(
      { err: error instanceof Error ? error.stack : String(error), turnId },
      "speech synthesis failed unexpectedly",
    );
    return Response.json({ error: "Speech is unavailable." }, { status: 503 });
  }
}
