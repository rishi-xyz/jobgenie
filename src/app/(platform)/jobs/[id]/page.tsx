import { formatDistanceToNowStrict } from "date-fns";
import { ArrowLeft, Banknote, Building2, Clock, ExternalLink, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { MatchReasons, MatchScore } from "@/components/jobs/match-score";
import { SaveJobButton } from "@/components/jobs/save-job-button";
import { SourceAttribution } from "@/components/jobs/source-attribution";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatEmploymentType, formatSalary, formatWorkMode } from "@/lib/job-format";
import { requireOnboardedUser } from "@/server/auth/require-user";
import { attributionFor } from "@/server/jobs/attribution";
import { getJobDetail } from "@/server/jobs/query";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const user = await requireOnboardedUser(`/jobs/${id}`);
  const job = await getJobDetail(id, user.id);

  return job
    ? { title: `${job.title} at ${job.company} · JobGenie` }
    : { title: "Posting · JobGenie" };
}

/**
 * One posting.
 *
 * Everything a decision needs on one screen: the posting itself, why it was
 * matched, what is missing from the profile, and the three things a user does
 * next — apply, write a cover letter for it, or track it.
 */
export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireOnboardedUser(`/jobs/${id}`);
  const job = await getJobDetail(id, user.id);

  if (!job) notFound();

  const attribution = attributionFor(job.source);
  /**
   * Where Apply goes.
   *
   * Jobicy and Remote OK both require the button to point at the posting on
   * their own site — "all application buttons redirect to the original job URL
   * provided in this feed" — so `applyMustUseSourceUrl` wins over the
   * employer's direct `applyUrl` even though the direct link would be one hop
   * shorter for the user. Breaking that term is how the feed gets revoked.
   */
  const applyHref = attribution?.applyMustUseSourceUrl ? job.url : (job.applyUrl ?? job.url);

  return (
    <div className="space-y-6">
      <Link
        href="/jobs"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        All jobs
      </Link>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <div className="space-y-3">
            <h1 className="text-3xl leading-tight font-bold">{job.title}</h1>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-4 w-4" aria-hidden="true" />
                {job.company}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-4 w-4" aria-hidden="true" />
                {job.isRemote ? "Remote" : (job.location ?? "Location not stated")}
              </span>
              {formatSalary(job) ? (
                <span className="inline-flex items-center gap-1">
                  <Banknote className="h-4 w-4" aria-hidden="true" />
                  {formatSalary(job)}
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1">
                <Clock className="h-4 w-4" aria-hidden="true" />
                {job.publishedAt
                  ? `Posted ${formatDistanceToNowStrict(job.publishedAt)} ago`
                  : `Ingested ${formatDistanceToNowStrict(job.ingestedAt)} ago`}
              </span>
            </p>

            <div className="flex flex-wrap gap-1.5">
              {job.employmentType ? (
                <Badge variant="secondary">{formatEmploymentType(job.employmentType)}</Badge>
              ) : null}
              {job.workMode ? (
                <Badge variant="secondary">{formatWorkMode(job.workMode)}</Badge>
              ) : null}
              {job.tags.map((tag) => (
                <Badge key={tag} variant="outline">
                  {tag}
                </Badge>
              ))}
            </div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">The posting</CardTitle>
            </CardHeader>
            <CardContent>
              {job.descriptionText ? (
                /**
                 * Plain text, deliberately.
                 *
                 * `job.descriptionHtml` came from a job board that got it from
                 * an employer's web form: it is markup we do not control, and
                 * `dangerouslySetInnerHTML` would hand any of those parties
                 * script execution on a signed-in page. `whitespace-pre-line`
                 * keeps the paragraph breaks the normaliser preserved.
                 */
                <p className="text-sm leading-relaxed whitespace-pre-line">{job.descriptionText}</p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  This board did not include a description. Open the original posting to read it.
                </p>
              )}
            </CardContent>
          </Card>

          {job.alsoAtCompany.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Also at {job.company}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {job.alsoAtCompany.map((other) => (
                  <Link
                    key={other.id}
                    href={`/jobs/${other.id}`}
                    className="block text-sm hover:underline"
                  >
                    {other.title}
                    {other.location ? (
                      <span className="text-muted-foreground"> · {other.location}</span>
                    ) : null}
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card>
            <CardContent className="space-y-4 p-5">
              <MatchScore score={job.score} />

              {job.reasons.length > 0 ? (
                <MatchReasons reasons={job.reasons} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Not scored for you yet. Matching runs every few hours.
                </p>
              )}

              {job.missingSkills.length > 0 ? (
                <div className="space-y-2 border-t pt-3">
                  <p className="text-sm font-medium">
                    What this posting asks for that you have not listed
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {job.missingSkills.map((skill) => (
                      <Badge key={skill} variant="outline" className="border-amber-500/40">
                        {skill}
                      </Badge>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Add them in{" "}
                    <Link href="/settings/profile" className="underline underline-offset-4">
                      your profile
                    </Link>{" "}
                    if you have them — the score uses that list.
                  </p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <div className="space-y-2">
            <Button asChild className="w-full">
              <a
                href={applyHref}
                target="_blank"
                rel={attribution?.requiresFollowedLink ? "noopener" : "noopener noreferrer"}
              >
                Apply on {attribution?.name ?? "the original site"}
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            </Button>

            <Button asChild variant="outline" className="w-full">
              {/* The cover-letter generator grounds itself in this posting and
                  the user's resume (task 4.3), hence the jobId. */}
              <Link href={`/ai-cover-letter/new?jobId=${job.id}`}>Write a cover letter</Link>
            </Button>

            <Button asChild variant="outline" className="w-full">
              {/* Same reason as the cover letter: the session is grounded in
                  this posting, so the interviewer asks about the work the
                  posting actually describes. */}
              <Link href={`/interview/live?jobId=${job.id}`}>Practise an interview</Link>
            </Button>

            <SaveJobButton
              jobId={job.id}
              saved={job.applicationId !== null}
              stage={job.applicationStage}
              className="w-full"
            />

            {job.applicationStage && job.applicationStage !== "SAVED" ? (
              <p className="text-center text-xs text-muted-foreground">
                In your tracker as {job.applicationStage.toLowerCase()}
              </p>
            ) : null}
          </div>

          <SourceAttribution source={job.source} href={job.url} className="block text-center" />
        </aside>
      </div>
    </div>
  );
}
