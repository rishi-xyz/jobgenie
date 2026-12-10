import { Mic } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { getInterviewHistory } from "@/actions/interview-live";

/**
 * Spoken interviews, on the interview-prep hub.
 *
 * Deliberately a separate card from the quiz history rather than a merged
 * list: the two are not comparable. A quiz score is the proportion of
 * multiple-choice questions answered correctly; an interview score is a
 * judgement about answers given out loud. Averaging them into one "interview
 * readiness" number would be the kind of invented metric this rebuild has been
 * removing.
 */
export default function LiveSessionsCard({
  sessions,
}: {
  sessions: Awaited<ReturnType<typeof getInterviewHistory>>;
}) {
  const completed = sessions.filter((session) => session.status === "COMPLETED");

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Mic className="size-5" aria-hidden />
              Spoken interview
            </CardTitle>
            <CardDescription>
              Answer out loud and the interviewer follows up on what you said. Scored answer by
              answer, with a debrief at the end.
            </CardDescription>
          </div>
          <Button asChild>
            <Link href="/interview/live">
              {sessions.some((session) => session.status === "ACTIVE")
                ? "Continue interview"
                : "Start one"}
            </Link>
          </Button>
        </div>
      </CardHeader>

      {completed.length > 0 ? (
        <CardContent>
          <ul className="divide-y">
            {completed.slice(0, 5).map((session) => (
              <li key={session.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{session.role}</p>
                  <p className="text-xs text-muted-foreground">
                    {session.startedAt.toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                    })}{" "}
                    · {session.category.toLowerCase().replace("_", " ")} ·{" "}
                    {Math.floor(session._count.turns / 2)}{" "}
                    {Math.floor(session._count.turns / 2) === 1 ? "question" : "questions"}
                  </p>
                </div>
                {session.overallScore !== null ? (
                  <Badge variant={session.overallScore >= 60 ? "secondary" : "destructive"}>
                    {session.overallScore} / 100
                  </Badge>
                ) : null}
              </li>
            ))}
          </ul>
        </CardContent>
      ) : null}
    </Card>
  );
}
