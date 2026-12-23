import { interviewSetupSchema } from "@/lib/schema";
import { OwnKeyRequiredError } from "@/server/ai/errors";
import { hasOwnKey } from "@/server/ai/keys";
import { aiResult } from "@/server/ai/result";
import { getCurrentUser } from "@/server/auth/require-user";
import { beginInterview } from "@/server/interview/begin";
import { ResumeUploadError } from "@/server/resume/pdf/errors";
import { respond } from "@/server/resume/respond";
import { readResumeUpload } from "@/server/resume/upload";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Starts an interview from the resume in the request body.
 *
 * Only on the user's own key: the whole resume goes into the prompt, and an
 * interview is several more calls after that. Checked here before the file is
 * read, and again by the gateway, which is what decides who pays.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  const params = new URL(request.url).searchParams;
  return respond<{ sessionId: string }>(async () => {
    const setup = interviewSetupSchema.safeParse({
      role: params.get("role") ?? undefined,
      category: params.get("category"),
      difficulty: params.get("difficulty"),
      plannedTurns: Number(params.get("plannedTurns") ?? 5),
    });
    if (!setup.success) {
      throw new ResumeUploadError(
        setup.error.issues[0]?.message ?? "That setup is not valid.",
        400,
      );
    }

    if (!(await hasOwnKey(user.id))) {
      return aiResult(async () => {
        throw new OwnKeyRequiredError("No key of their own");
      });
    }

    const resume = await readResumeUpload(request, user.id);
    return aiResult(async () => {
      const session = await beginInterview(user, setup.data, resume.forModel);
      return { sessionId: session.id };
    });
  });
}
