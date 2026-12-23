import { formatDistanceToNowStrict } from "date-fns";
import { Banknote, Building2, MapPin } from "lucide-react";
import Link from "next/link";

import { MatchReasons, MatchScore } from "@/components/jobs/match-score";
import { SaveJobButton } from "@/components/jobs/save-job-button";
import { SourceAttribution } from "@/components/jobs/source-attribution";
import { Badge } from "@/components/ui/badge";
import { formatEmploymentType, formatSalary } from "@/lib/job-format";
import type { JobListItem } from "@/server/jobs/query";

/**
 * One posting in the list.
 *
 * The card leads with the match score and its reasons, because the ordering it
 * sits in is by score: a list sorted by a number it does not show is a list
 * whose order looks arbitrary.
 */
export function JobCard({ job }: { job: JobListItem }) {
  const posted = job.publishedAt ? `${formatDistanceToNowStrict(job.publishedAt)} ago` : "recently";

  const salary = formatSalary(job);

  return (
    <article className="grid gap-x-8 gap-y-4 rounded-xl border bg-card p-5 transition-colors hover:border-input sm:grid-cols-[minmax(0,1fr)_10rem]">
      <div className="min-w-0 space-y-3">
        <div className="space-y-1">
          <h2 className="text-lg leading-snug font-semibold">
            <Link
              href={`/jobs/${job.id}`}
              className="rounded-sm hover:text-primary hover:underline hover:underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {job.title}
            </Link>
          </h2>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Building2 className="size-3.5" aria-hidden="true" />
              {job.company}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-3.5" aria-hidden="true" />
              {job.isRemote ? "Remote" : (job.location ?? "Location not stated")}
            </span>
            {salary ? (
              <span className="inline-flex items-center gap-1.5">
                <Banknote className="size-3.5" aria-hidden="true" />
                {salary}
              </span>
            ) : null}
            <span>Posted {posted}</span>
          </p>
        </div>

        {job.reasons.length > 0 ? (
          <MatchReasons reasons={job.reasons} limit={3} />
        ) : job.excerpt ? (
          <p className="line-clamp-2 text-sm text-muted-foreground">{job.excerpt}</p>
        ) : null}

        <div className="flex flex-wrap items-center gap-1.5">
          {job.employmentType ? (
            <Badge variant="secondary">{formatEmploymentType(job.employmentType)}</Badge>
          ) : null}
          {job.tags.slice(0, 5).map((tag) => (
            <Badge key={tag} variant="outline" className="font-normal">
              {tag}
            </Badge>
          ))}
        </div>
      </div>

      <div className="flex items-end justify-between gap-4 sm:flex-col sm:items-stretch sm:justify-between">
        <MatchScore score={job.score} reasons={job.reasons} className="w-36 sm:w-full" />
        <div className="flex flex-col items-end gap-2 sm:items-stretch">
          <SaveJobButton
            jobId={job.id}
            saved={job.applicationId !== null}
            stage={job.applicationStage}
          />
          <SourceAttribution source={job.source} href={job.url} className="sm:justify-center" />
        </div>
      </div>
    </article>
  );
}
