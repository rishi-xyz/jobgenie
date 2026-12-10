import type { Metadata } from "next";
import Link from "next/link";

import LiveInterview from "@/components/interview/live-interview";
import { Button } from "@/components/ui/button";
import { client } from "@/lib/prisma";
import { requireOnboardedUser } from "@/server/auth/require-user";
import { activeSession } from "@/server/interview/session";

export const metadata: Metadata = {
  title: "Spoken interview · JobGenie",
  description: "A mock interview you answer out loud, scored answer by answer.",
};

/**
 * `force-dynamic` because the page's whole job is to show whether an interview
 * is already in progress. A cached shell would offer "start an interview" to
 * someone who is halfway through one.
 */
export const dynamic = "force-dynamic";

export default async function LiveInterviewPage({
  searchParams,
}: {
  searchParams: Promise<{ jobId?: string }>;
}) {
  const user = await requireOnboardedUser("/interview/live");
  const { jobId } = await searchParams;

  /**
   * Arriving from a posting is the case worth optimising: the role is already
   * known, and the jobId is what grounds the questions in the real posting
   * rather than in the model's idea of the title. Looked up here rather than
   * trusted from the query string, so an id for a pruned or non-existent
   * posting simply falls back to a blank form.
   */
  const job = jobId
    ? await client.job.findUnique({
        where: { id: jobId },
        select: { id: true, title: true, company: true },
      })
    : null;

  const session = await activeSession(user.id);

  const defaultRole =
    job?.title ??
    [user.profile?.seniority, user.profile?.industry].filter(Boolean).join(" ").trim() ??
    "";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="gradient-title text-4xl font-bold">Spoken interview</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {job
              ? `Practising for ${job.title} at ${job.company}.`
              : "Answer out loud. Each question follows from what you just said."}
          </p>
        </div>
        <Button variant="ghost" size="sm" asChild>
          <Link href="/interview">Back to interview prep</Link>
        </Button>
      </div>

      <LiveInterview
        initialSession={session}
        defaultRole={defaultRole}
        jobId={job?.id ?? null}
        jobTitle={job ? `${job.title} at ${job.company}` : null}
      />
    </div>
  );
}
