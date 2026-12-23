import { ROAST_TONES, type RoastTone } from "@/server/ai/prompts/resume-roast";
import { getCurrentUser } from "@/server/auth/require-user";
import { respond } from "@/server/resume/respond";
import { roastResume, type ResumeReport } from "@/server/resume/roast";
import { readResumeUpload } from "@/server/resume/upload";

export const dynamic = "force-dynamic";
/** Reading the file, then up to four models at a minute each. */
export const maxDuration = 300;

/** An opinion on the PDF in the request body. Nothing is stored. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const tone = ROAST_TONES.find((value) => value === params.get("tone")) ?? ("brutal" as RoastTone);

  return respond<ResumeReport>(async () => {
    const resume = await readResumeUpload(request, user.id);
    return {
      ok: true,
      data: await roastResume({ user, resume, tone, jobId: params.get("jobId") }),
    };
  });
}
