import "server-only";

import { log } from "@/lib/logger";
import type { AiActionResult } from "@/server/ai/result";
import { ResumeUploadError } from "@/server/resume/pdf/errors";

const logger = log("resume:upload");

/**
 * Runs an upload route's work and turns every outcome into the one shape the
 * client reads. A refusal says why; anything unexpected is logged and says
 * nothing about itself, because parser errors can quote the file.
 */
export async function respond<T>(work: () => Promise<AiActionResult<T>>): Promise<Response> {
  const refuse = (message: string, status: number) =>
    Response.json(
      { ok: false, code: null, message, byokWouldHelp: false } satisfies AiActionResult<T>,
      { status, headers: NO_STORE },
    );

  try {
    return Response.json(await work(), { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ResumeUploadError) return refuse(error.message, error.status);
    logger.error({ err: error instanceof Error ? error.stack : "unknown" }, "resume upload failed");
    return refuse("Something went wrong reading that file. Please try again.", 500);
  }
}

/** The answer quotes someone's resume, so no cache along the way may keep it. */
const NO_STORE = { "Cache-Control": "no-store" };
