"use client";

import { CheckCircle2, RotateCcw, Target } from "lucide-react";

import SourceChips from "@/components/rag/source-chips";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { InterviewSessionView } from "@/server/interview/session";

/**
 * The debrief.
 *
 * The scores are shown with the answers that earned them, not as a single
 * number: "68 out of 100" tells a candidate nothing they can act on, whereas
 * the same number next to the answer where they forgot to mention the
 * trade-off does. This is also why the per-answer feedback written during the
 * interview is kept rather than being replaced by the summary.
 */
export default function LiveReport({
  session,
  onRestart,
}: {
  session: InterviewSessionView;
  onRestart: () => void;
}) {
  const answers = session.turns.filter((turn) => turn.role === "CANDIDATE");
  const score = session.overallScore ?? 0;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <CardTitle className="text-2xl">Interview debrief</CardTitle>
              <CardDescription>
                {session.role} · {answers.length} {answers.length === 1 ? "question" : "questions"}{" "}
                answered
              </CardDescription>
            </div>
            <div className="text-right">
              <p
                className={cn(
                  "text-4xl font-bold tabular-nums",
                  score >= 70 ? "text-primary" : score >= 40 ? "" : "text-destructive",
                )}
              >
                {score}
                <span className="text-lg font-normal text-muted-foreground">/100</span>
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <Progress value={score} aria-label={`Overall score ${score} out of 100`} />
          {session.verdict ? <p className="leading-relaxed">{session.verdict}</p> : null}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="size-4 text-primary" aria-hidden />
              What you showed
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {session.strengths.map((strength) => (
                <li key={strength} className="flex gap-2">
                  <span aria-hidden>·</span>
                  <span>{strength}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Target className="size-4" aria-hidden />
              What to work on
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {session.improvements.map((improvement) => (
                <li key={improvement} className="flex gap-2">
                  <span aria-hidden>·</span>
                  <span>{improvement}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <section className="space-y-4" aria-label="Answers and feedback">
        <h2 className="text-sm font-medium tracking-wide text-muted-foreground uppercase">
          Answer by answer
        </h2>

        <ol className="space-y-4">
          {session.turns.map((turn, index) => {
            if (turn.role !== "CANDIDATE") return null;
            const question = session.turns[index - 1];

            return (
              <li key={turn.id} className="space-y-2 rounded-lg border p-4">
                {question ? <p className="text-sm font-medium">{question.text}</p> : null}
                <p className="text-sm leading-relaxed text-muted-foreground">{turn.text}</p>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {turn.score !== null ? (
                    <Badge variant={turn.score >= 60 ? "secondary" : "destructive"}>
                      {turn.score} / 100
                    </Badge>
                  ) : null}
                  {turn.audioMs ? (
                    <span className="text-xs text-muted-foreground">
                      spoken for {Math.round(turn.audioMs / 1_000)}s
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">typed</span>
                  )}
                </div>

                {turn.feedback ? <p className="text-sm">{turn.feedback}</p> : null}
                {turn.missed.length > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    A stronger answer would have covered: {turn.missed.join("; ")}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>

      {/* What the questions were grounded in — the same chips the quiz uses, so
          a user can see whether it interviewed them on the real posting. */}
      <SourceChips citations={session.citations} />

      <Button onClick={onRestart} variant="outline">
        <RotateCcw className="mr-2 size-4" aria-hidden />
        Run another interview
      </Button>
    </div>
  );
}
