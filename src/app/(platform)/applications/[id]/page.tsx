import { formatDistanceToNowStrict, format } from "date-fns";
import { ArrowLeft, Building2, ExternalLink, MapPin, PenBox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import {
  AddNoteForm,
  ApplicationDetailForm,
} from "@/components/applications/application-detail-form";
import { STAGE_ACCENTS, STAGE_LABELS } from "@/components/applications/stage-meta";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatSalary } from "@/lib/job-format";
import { cn } from "@/lib/utils";
import { getApplication } from "@/server/applications/query";
import { requireOnboardedUser } from "@/server/auth/require-user";

export const metadata: Metadata = { title: "Application · JobGenie" };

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
      <Link
        href="/applications"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        All applications
      </Link>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn("h-2.5 w-2.5 rounded-full", STAGE_ACCENTS[application.stage])}
                aria-hidden="true"
              />
              <Badge variant="secondary">{STAGE_LABELS[application.stage]}</Badge>
              {application.jobId === null ? <Badge variant="outline">Added by hand</Badge> : null}
              {application.score !== null ? (
                <Badge variant="outline">{Math.round(application.score)} match</Badge>
              ) : null}
            </div>

            <h1 className="text-3xl leading-tight font-bold">{application.title}</h1>

            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-4 w-4" aria-hidden="true" />
                {application.company}
              </span>
              {application.isRemote || application.location ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  {application.isRemote ? "Remote" : application.location}
                </span>
              ) : null}
              {salary ? <span>{salary}</span> : null}
              {application.appliedAt ? (
                <span>Applied {formatDistanceToNowStrict(application.appliedAt)} ago</span>
              ) : null}
            </p>

            <div className="flex flex-wrap gap-2">
              {application.jobId ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/jobs/${application.jobId}`}>Open the posting here</Link>
                </Button>
              ) : null}
              {application.url ? (
                <Button asChild variant="outline" size="sm">
                  <a href={application.url} target="_blank" rel="noopener noreferrer">
                    Original listing
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </Button>
              ) : null}
              {application.jobId ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/ai-cover-letter/new?jobId=${application.jobId}`}>
                    <PenBox className="h-3.5 w-3.5" aria-hidden="true" />
                    Write a cover letter
                  </Link>
                </Button>
              ) : null}
            </div>

            {application.coverLetters.length > 0 ? (
              <p className="text-sm text-muted-foreground">
                Cover letters for this role:{" "}
                {application.coverLetters.map((letter, index) => (
                  <span key={letter.id}>
                    {index > 0 ? ", " : ""}
                    <Link
                      href={`/ai-cover-letter/${letter.id}`}
                      className="underline underline-offset-4"
                    >
                      {format(letter.createdAt, "d MMM")}
                    </Link>
                  </span>
                ))}
              </p>
            ) : null}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Timeline</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <AddNoteForm applicationId={application.id} />

              <ol className="space-y-3">
                {application.events.map((event) => (
                  <li key={event.id} className="flex gap-3">
                    <span
                      className={cn(
                        "mt-1.5 h-2 w-2 shrink-0 rounded-full",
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
                              {STAGE_LABELS[event.fromStage]} →{" "}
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
          <Card className="lg:sticky lg:top-24">
            <CardHeader>
              <CardTitle className="text-base">Your notes</CardTitle>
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
