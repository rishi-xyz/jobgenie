"use client";

import { CheckCircle2, MinusCircle, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { QuizAttemptWithAnswers } from "@/types/interview";

/**
 * Renders a completed attempt.
 *
 * Reads the QuizAnswer rows directly. Previously this took a Json[] blob whose
 * `userAnswer` was a single corrupted character (the action indexed a
 * comma-joined string by position), so the review showed garbage answers and a
 * red X on questions the user had actually got right.
 */
export default function QuizResult({
  result,
  hideStartNew = false,
  onStartNew,
}: {
  result: QuizAttemptWithAnswers | null;
  hideStartNew?: boolean;
  onStartNew: () => void;
}) {
  if (!result) return null;

  const right = result.answers.filter((answer) => answer.isCorrect).length;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="flex items-baseline gap-2">
          <span className="font-display text-4xl font-bold tabular-nums">
            {Math.round(result.score)}%
          </span>
          {result.answers.length > 0 ? (
            <span className="text-sm text-muted-foreground">
              {right} of {result.answers.length} correct
            </span>
          ) : null}
        </p>
        <Progress
          value={Math.min(100, Math.max(0, result.score))}
          aria-label={`Score: ${Math.round(result.score)}%`}
        />
      </div>

      {result.improvementTip && (
        <div className="rounded-lg bg-accent p-4 text-sm text-accent-foreground">
          <p className="font-medium">What to work on</p>
          <p className="mt-1">{result.improvementTip}</p>
        </div>
      )}

      {!hideStartNew && <Button onClick={onStartNew}>Take another quiz</Button>}

      <div className="space-y-3">
        <h2 className="font-semibold">Your answers</h2>

        {result.answers.length === 0 ? (
          <p className="text-sm text-muted-foreground">This attempt has no recorded answers.</p>
        ) : (
          <ol className="space-y-3">
            {result.answers.map((answer) => {
              const skipped = answer.selectedIndex === null;
              const selected =
                answer.selectedIndex === null ? null : answer.options[answer.selectedIndex];
              const correct = answer.options[answer.correctIndex];

              return (
                <li key={answer.id} className="space-y-3 rounded-lg border p-4 text-sm">
                  <div className="flex items-start gap-3">
                    {skipped ? (
                      <MinusCircle
                        className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                        role="img"
                        aria-label="Skipped"
                      />
                    ) : answer.isCorrect ? (
                      <CheckCircle2
                        className="mt-0.5 size-5 shrink-0 text-success"
                        role="img"
                        aria-label="Correct"
                      />
                    ) : (
                      <XCircle
                        className="mt-0.5 size-5 shrink-0 text-destructive"
                        role="img"
                        aria-label="Incorrect"
                      />
                    )}
                    <p className="text-base font-medium">{answer.prompt}</p>
                  </div>

                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 pl-8">
                    <dt className="text-muted-foreground">You said</dt>
                    <dd>{skipped ? "Skipped" : selected}</dd>
                    {!answer.isCorrect && (
                      <>
                        <dt className="text-muted-foreground">Correct</dt>
                        <dd className="font-medium">{correct}</dd>
                      </>
                    )}
                  </dl>

                  {answer.explanation && (
                    <p className="pl-8 leading-relaxed text-muted-foreground">
                      {answer.explanation}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
