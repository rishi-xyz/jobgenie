import { formatDistanceToNowStrict, format } from "date-fns";
import { Building2, ExternalLink, MapPin, Mic, Flame } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import {
  AddNoteForm,
  ApplicationDetailForm,
} from "@/components/applications/application-detail-form";
import { STAGE_ACCENTS, STAGE_LABELS } from "@/components/applications/stage-meta";
import { PageHeader } from "@/components/globals/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatSalary } from "@/lib/job-format";
import { cn } from "@/lib/utils";
import { getApplication } from "@/server/applications/query";
import { requireOnboardedUser } from "@/server/auth/require-user";

export const metadata: Metadata = { title: "Application | JobGenie" };

/**
 * One application, with its history.
 *
 * The timeline is the point: it is the only record of what actually happened,
 * and it is what the funnel is computed from. A stage field alone cannot tell
 * you that a rejection came after three interviews.
 */
export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireOnboardedUser("/applications");
  const application = await getApplication(id, user.id);

  if (!application) notFound();

  const salary = formatSalary(application);

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/applications", label: "All applications" }}
        title={application.title}
        description={
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1.5">
              <Building2 className="size-4" aria-hidden="true" />
              {application.company}
            </span>
            {application.isRemote || application.location ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" aria-hidden="true" />
                {application.isRemote ? "Remote" : application.location}
              </span>
            ) : null}
            {salary ? <span>{salary}</span> : null}
            {application.appliedAt ? (
              <span>Applied {formatDistanceToNowStrict(application.appliedAt)} ago</span>
            ) : null}
          </p>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="gap-1.5">
                <span
                  className={cn("size-2 rounded-full", STAGE_ACCENTS[application.stage])}
                  aria-hidden="true"
                />
                {STAGE_LABELS[application.stage]}
              </Badge>
              {application.jobId === null ? <Badge variant="outline">Added by hand</Badge> : null}
              {application.score !== null ? (
                <Badge variant="outline">Match score {Math.round(application.score)}</Badge>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2">
              {application.jobId ? (
                <>
                  <Button asChild size="sm">
                    <Link href={`/interview/live?jobId=${application.jobId}`}>
                      <Mic aria-hidden="true" />
                      Practise the interview
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/resume?jobId=${application.jobId}`}>
                      <Flame aria-hidden="true" />
                      Check my resume against it
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/jobs/${application.jobId}`}>View posting</Link>
                  </Button>
                </>
              ) : null}
              {application.url ? (
                <Button asChild variant="outline" size="sm">
                  <a href={application.url} target="_blank" rel="noopener noreferrer">
                    Original listing
                    <ExternalLink aria-hidden="true" />
                  </a>
                </Button>
              ) : null}
            </div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Timeline</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <AddNoteForm applicationId={application.id} />

              <ol className="space-y-5 border-l pl-5">
                {application.events.map((event) => (
                  <li key={event.id} className="relative">
                    <span
                      className={cn(
                        "absolute top-1.5 -left-[25.5px] size-2.5 rounded-full ring-4 ring-card",
                        STAGE_ACCENTS[event.toStage],
                      )}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm">
                        {/**
                         * A note has no fromStage, so it renders as a comment
                         * rather than as a move that never happened.
                         */}
                        {event.fromStage ? (
                          <>
                            <span className="text-muted-foreground">
                              {STAGE_LABELS[event.fromStage]} to{" "}
                            </span>
                            <span className="font-medium">{STAGE_LABELS[event.toStage]}</span>
                          </>
                        ) : (
                          <span className="font-medium">{STAGE_LABELS[event.toStage]}</span>
                        )}
                      </p>
                      {event.note ? (
                        <p className="text-sm text-muted-foreground">{event.note}</p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {format(event.occurredAt, "d MMM yyyy, HH:mm")}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>

        <aside>
          <Card className="xl:sticky xl:top-20">
            <CardHeader>
              <CardTitle className="text-base">Next step and notes</CardTitle>
            </CardHeader>
            <CardContent>
              <ApplicationDetailForm
                applicationId={application.id}
                notes={application.notes}
                nextAction={application.nextAction}
                nextActionAt={application.nextActionAt}
              />
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
