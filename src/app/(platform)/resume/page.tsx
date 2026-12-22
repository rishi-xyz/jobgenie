import Link from "next/link";
import { FileText, MessageSquareQuote, Star } from "lucide-react";

import { listResumes } from "@/actions/resume";
import { NewResumeButton } from "@/components/resume/new-resume-button";
import { ResumeCardActions } from "@/components/resume/resume-card-actions";
import { scoreTone } from "@/components/resume/ats-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/server/auth/require-user";
import { createResumeFor } from "@/server/resume/create";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * The resume list.
 *
 * This page used to be the editor, reading `findFirst` — so a user had exactly
 * one resume however many the schema allowed. Tailoring a resume per role is
 * the single most effective thing a candidate can do, and it was impossible.
 */
export default async function ResumePage() {
  // requireUser() redirects; the old code called getResume() first and threw
  // "Unauthorized" into an unstyled error screen.
  const user = await requireUser("/resume");
  const resumes = await listResumes();

  if (resumes.length === 0) {
    // Nothing to list, so skip the empty state and open an editor. The old
    // single-resume behaviour, for a user who has never been here. Not the
    // createResume action: it revalidates, which Next refuses during render.
    const resume = await createResumeFor(user.id, "My resume");
    redirect(`/resume/${resume.id}`);
  }

  return (
    <div className="container mx-auto space-y-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Resumes</h1>
          <p className="text-sm text-muted-foreground">
            One per kind of role you are going after. The primary one is what cover letters and job
            matching read.
          </p>
        </div>
        <NewResumeButton />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {resumes.map((resume) => {
          const latest = resume.analyses[0];

          return (
            <Card key={resume.id} className="flex flex-col">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">
                      <Link href={`/resume/${resume.id}`} className="hover:underline">
                        {resume.title}
                      </Link>
                    </CardTitle>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Edited{" "}
                      {resume.updatedAt.toLocaleDateString(undefined, {
                        day: "numeric",
                        month: "short",
                      })}
                      {resume._count.versions > 0
                        ? ` · ${resume._count.versions} earlier ${
                            resume._count.versions === 1 ? "version" : "versions"
                          }`
                        : ""}
                    </p>
                  </div>
                  <ResumeCardActions
                    resumeId={resume.id}
                    title={resume.title}
                    isPrimary={resume.isPrimary}
                    analysisCount={resume._count.analyses}
                  />
                </div>

                {resume.isPrimary ? (
                  <Badge variant="secondary" className="mt-2 w-fit font-normal">
                    <Star className="mr-1 h-3 w-3" />
                    Primary
                  </Badge>
                ) : null}
              </CardHeader>

              <CardContent className="mt-auto space-y-3">
                {latest ? (
                  <div className="flex items-baseline gap-3">
                    <span
                      className={`text-2xl font-semibold tabular-nums ${scoreTone(
                        latest.overallScore,
                      )}`}
                    >
                      {latest.overallScore}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      overall · ATS {latest.atsScore}
                    </span>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Not scored yet.</p>
                )}

                <div className="flex gap-2">
                  <Button variant="outline" size="sm" asChild className="flex-1">
                    <Link href={`/resume/${resume.id}`}>
                      <FileText className="mr-1.5 h-3.5 w-3.5" />
                      Edit
                    </Link>
                  </Button>
                  <Button variant="outline" size="sm" asChild className="flex-1">
                    <Link href={`/resume/${resume.id}/roast`}>
                      <MessageSquareQuote className="mr-1.5 h-3.5 w-3.5" />
                      {latest ? "Re-score" : "Score"}
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
