import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/components/globals/page-header";
import { RoastView } from "@/components/resume/roast-view";
import { client } from "@/lib/prisma";
import { requireUser } from "@/server/auth/require-user";

export const metadata: Metadata = {
  title: "Resume roast | JobGenie",
  description: "Upload your resume and get an honest opinion on it.",
};

export const dynamic = "force-dynamic";

export default async function ResumeRoastPage({
  searchParams,
}: {
  searchParams: Promise<{ jobId?: string }>;
}) {
  await requireUser("/resume");
  const { jobId } = await searchParams;

  // Looked up rather than trusted, so an id for a posting that has gone just
  // means a roast against the user's matches.
  const job =
    typeof jobId === "string"
      ? await client.job.findUnique({
          where: { id: jobId },
          select: { id: true, title: true, company: true },
        })
      : null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Resume roast"
        description={
          job ? (
            <p>
              Measured against {job.title} at {job.company}.{" "}
              <Link href="/resume" className="underline underline-offset-4">
                Use all my matches instead
              </Link>
            </p>
          ) : (
            "Upload your resume for a blunt opinion, the lines to fix, and the checks hiring software runs."
          )
        }
      />
      <RoastView key={job?.id ?? "all"} jobId={job?.id ?? null} />
    </div>
  );
}
