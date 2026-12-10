import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { getResumeById } from "@/actions/resume";
import { RoastView } from "@/components/resume/roast-view";
import { Button } from "@/components/ui/button";
import { client } from "@/lib/prisma";
import { requireUser } from "@/server/auth/require-user";
import { auditResume } from "@/server/resume/ats";
import { keywordGaps } from "@/server/resume/keywords";

export const dynamic = "force-dynamic";

/**
 * The teardown.
 *
 * The audit and the keyword counts are computed here, on the server, before
 * the page is sent — so it opens with real feedback rather than an empty state
 * and a button. The model call is the user's choice, and it costs quota.
 */
export default async function ResumeRoastPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ jobId?: string }>;
}) {
  const { id } = await params;
  const { jobId } = await searchParams;

  const user = await requireUser(`/resume/${id}/roast`);
  const resume = await getResumeById(id);
  if (!resume) notFound();

  const job = jobId
    ? await client.job.findUnique({
        where: { id: jobId },
        select: { id: true, title: true, company: true },
      })
    : null;

  const [audit, keywords] = await Promise.all([
    Promise.resolve(auditResume(resume.content)),
    keywordGaps(user.id, resume.content, { jobId: job?.id ?? null }),
  ]);

  return (
    <div className="container mx-auto space-y-6 py-6">
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link href={`/resume/${resume.id}`}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to the editor
        </Link>
      </Button>

      {resume.content.trim() ? (
        <RoastView
          resumeId={resume.id}
          resumeTitle={resume.title}
          audit={audit}
          keywords={keywords}
          job={job}
        />
      ) : (
        <div className="rounded-lg border border-dashed p-10 text-center">
          <p className="font-medium">There is nothing here to score yet.</p>
          <p className="text-muted-foreground mt-1 text-sm">
            Write or paste your resume in the editor first.
          </p>
          <Button asChild className="mt-4">
            <Link href={`/resume/${resume.id}`}>Open the editor</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
