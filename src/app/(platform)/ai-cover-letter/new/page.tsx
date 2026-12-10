import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import CoverLetterGenerator from "@/components/cover-letter/cover-letter-generator";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { client } from "@/lib/prisma";
import { requireUser } from "@/server/auth/require-user";

/**
 * Prefilled from a posting when `?jobId=` is present.
 *
 * That parameter is how "Write a cover letter" on a job page avoids asking the
 * user to paste a description they were just reading — and it is what lets
 * generation ground itself in the posting's indexed requirement passages
 * rather than in whatever text happened to be pasted.
 */
export default async function NewCoverLetterPage({
  searchParams,
}: {
  searchParams: Promise<{ jobId?: string }>;
}) {
  await requireUser("/ai-cover-letter/new");
  const { jobId } = await searchParams;

  const job = jobId
    ? await client.job.findUnique({
        where: { id: jobId },
        select: { id: true, title: true, company: true, descriptionText: true },
      })
    : null;

  return (
    <div className="container mx-auto py-6">
      <div className="flex flex-col space-y-2">
        <Link href={job ? `/jobs/${job.id}` : "/ai-cover-letter"}>
          <Button variant="link" className="gap-2 pl-0">
            <ArrowLeft className="h-4 w-4" />
            {job ? "Back to the posting" : "Back to Cover Letters"}
          </Button>
        </Link>

        <div className="pb-6">
          <h1 className="gradient-title text-6xl font-bold">Create Cover Letter</h1>
          <p className="text-muted-foreground">
            {job
              ? `Tailored to ${job.title} at ${job.company}, grounded in your resume.`
              : "Generate a tailored cover letter for your job application"}
          </p>
        </div>
      </div>

      {jobId && !job ? (
        <Card className="mb-6 border-dashed">
          <CardContent className="p-4 text-sm text-muted-foreground">
            That posting is no longer in the database — it may have passed its retention window. The
            form below still works if you paste the description.
          </CardContent>
        </Card>
      ) : null}

      <CoverLetterGenerator
        defaults={
          job
            ? {
                jobId: job.id,
                companyName: job.company,
                jobTitle: job.title,
                // Capped by the gateway anyway; this keeps the textarea usable.
                jobDescription: job.descriptionText?.slice(0, 6_000) ?? "",
              }
            : undefined
        }
      />
    </div>
  );
}
