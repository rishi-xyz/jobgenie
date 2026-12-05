"use client";

import { CheckCircle2, MinusCircle, Trophy, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CardContent, CardFooter } from "@/components/ui/card";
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

  return (
    <div className="mx-auto">
      <h1 className="flex items-center gap-2 gradient-title text-3xl">
        <Trophy className="h-6 w-6 text-yellow-500" />
        Quiz Results
      </h1>

      <CardContent className="space-y-6">
        <div className="space-y-2 text-center">
          <h3 className="text-2xl font-bold">{result.score.toFixed(1)}%</h3>
          <Progress value={Math.min(100, Math.max(0, result.score))} className="w-full" />
        </div>

        {result.improvementTip && (
          <div className="rounded-lg bg-muted p-4">
            <p className="font-medium">Improvement tip</p>
            <p className="text-muted-foreground">{result.improvementTip}</p>
          </div>
        )}

        <div className="space-y-4">
          <h3 className="font-medium">Question review</h3>

          {result.answers.length === 0 ? (
            <p className="text-sm text-muted-foreground">This attempt has no recorded answers.</p>
          ) : (
            result.answers.map((answer) => {
              const skipped = answer.selectedIndex === null;
              const selected =
                answer.selectedIndex === null ? null : answer.options[answer.selectedIndex];
              const correct = answer.options[answer.correctIndex];

              return (
                <div key={answer.id} className="space-y-2 rounded-lg border p-4">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium">{answer.prompt}</p>
                    {skipped ? (
                      <MinusCircle
                        className="h-5 w-5 flex-shrink-0 text-muted-foreground"
                        aria-label="Skipped"
                      />
                    ) : answer.isCorrect ? (
                      <CheckCircle2
                        className="h-5 w-5 flex-shrink-0 text-green-500"
                        aria-label="Correct"
                      />
                    ) : (
                      <XCircle
                        className="h-5 w-5 flex-shrink-0 text-red-500"
                        aria-label="Incorrect"
                      />
                    )}
                  </div>

                  <div className="text-sm text-muted-foreground">
                    <p>Your answer: {skipped ? "skipped" : selected}</p>
                    {!answer.isCorrect && <p>Correct answer: {correct}</p>}
                  </div>

                  {answer.explanation && (
                    <div className="rounded bg-muted p-2 text-sm">
                      <p className="font-medium">Explanation</p>
                      <p>{answer.explanation}</p>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </CardContent>

      {!hideStartNew && (
        <CardFooter>
          <Button onClick={onStartNew} className="w-full">
            Start new quiz
          </Button>
        </CardFooter>
      )}
    </div>
  );
}
