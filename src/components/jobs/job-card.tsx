import { formatDistanceToNowStrict } from "date-fns";
import { Banknote, Building2, MapPin } from "lucide-react";
import Link from "next/link";

import { MatchReasons, MatchScore } from "@/components/jobs/match-score";
import { SaveJobButton } from "@/components/jobs/save-job-button";
import { SourceAttribution } from "@/components/jobs/source-attribution";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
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

  return (
    <Card className="transition-colors hover:border-brand/40">
      <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="space-y-1">
            <h2 className="text-lg leading-tight font-semibold">
              <Link href={`/jobs/${job.id}`} className="hover:underline">
                {job.title}
              </Link>
            </h2>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                {job.company}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {job.isRemote ? "Remote" : (job.location ?? "Location not stated")}
              </span>
              {formatSalary(job) ? (
                <span className="inline-flex items-center gap-1">
                  <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                  {formatSalary(job)}
                </span>
              ) : null}
              <span>{posted}</span>
            </p>
          </div>

          {job.reasons.length > 0 ? (
            <MatchReasons reasons={job.reasons} limit={2} />
          ) : job.excerpt ? (
            <p className="line-clamp-2 text-sm text-muted-foreground">{job.excerpt}</p>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5">
            {job.employmentType ? (
              <Badge variant="secondary">{formatEmploymentType(job.employmentType)}</Badge>
            ) : null}
            {job.tags.slice(0, 5).map((tag) => (
              <Badge key={tag} variant="outline">
                {tag}
              </Badge>
            ))}
            {job.applicationStage ? (
              <Badge className="ml-1">{job.applicationStage.toLowerCase()}</Badge>
            ) : null}
          </div>

          <SourceAttribution source={job.source} href={job.url} />
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2">
          <MatchScore score={job.score} />
          <SaveJobButton
            jobId={job.id}
            saved={job.applicationId !== null}
            stage={job.applicationStage}
          />
        </div>
      </CardContent>
    </Card>
  );
}
