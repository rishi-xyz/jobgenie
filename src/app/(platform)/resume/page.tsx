import ResumeBuilder from "@/components/resume/resume-builder";
import { getResume } from "@/actions/resume";
import { requireUser } from "@/server/auth/require-user";

export const dynamic = "force-dynamic";

export default async function ResumePage() {
  // Previously this called getResume() first, which threw "Unauthorized" into
  // an unstyled error screen before the `if (!auth?.user) return null` branch
  // (itself a blank page) could ever run. requireUser() redirects instead.
  const user = await requireUser("/resume");
  const resume = await getResume();

  return (
    <div className="container mx-auto py-6">
      <ResumeBuilder initialContent={resume?.content ?? ""} user={user} />
    </div>
  );
}
