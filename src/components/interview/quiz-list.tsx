"use client";

import { format } from "date-fns";
import { ChevronRight, ListChecks } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import QuizResult from "@/components/interview/quiz-result";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { QuizAttemptWithAnswers } from "@/types/interview";

const FIRST_SHOWN = 5;

/** The quiz: the way in, how it has gone, and every past attempt to review. */
export default function QuizList({ assessments }: { assessments: QuizAttemptWithAnswers[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<QuizAttemptWithAnswers | null>(null);
  const [showAll, setShowAll] = useState(false);

  const questions = assessments.reduce((sum, attempt) => sum + attempt.answers.length, 0);
  const average =
    assessments.reduce((sum, attempt) => sum + attempt.score, 0) / (assessments.length || 1);
  const shown = showAll ? assessments : assessments.slice(0, FIRST_SHOWN);

  return (
    <Card>
      <CardHeader>
        <div className="space-y-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ListChecks className="size-5" aria-hidden="true" />
              Quiz
            </CardTitle>
            <CardDescription className="mt-1.5">
              Ten multiple-choice questions drawn from your industry and skills, with an explanation
              for each answer.
            </CardDescription>
          </div>
          <Button asChild>
            <Link href="/interview/mock">Take a quiz</Link>
          </Button>
        </div>
      </CardHeader>

      {assessments.length > 0 ? (
        <CardContent className="border-t pt-4">
          <h3 className="text-sm font-medium">Past quizzes</h3>
          <p className="mb-1 text-sm text-muted-foreground">
            {Math.round(average)}% on average over {questions} questions.
          </p>
          <ul className="divide-y">
            {shown.map((attempt) => (
              <li key={attempt.id}>
                <button
                  type="button"
                  onClick={() => setSelected(attempt)}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">
                      {format(new Date(attempt.createdAt), "d MMM yyyy")}
                    </span>
                    {attempt.improvementTip ? (
                      <span className="line-clamp-1 text-xs text-muted-foreground">
                        {attempt.improvementTip}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-sm font-semibold tabular-nums">
                    {Math.round(attempt.score)}%
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {assessments.length > FIRST_SHOWN && !showAll ? (
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => setShowAll(true)}>
              Show all {assessments.length}
            </Button>
          ) : null}
        </CardContent>
      ) : null}

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Quiz review</DialogTitle>
            <DialogDescription>
              {selected ? format(new Date(selected.createdAt), "d MMMM yyyy, HH:mm") : ""}
            </DialogDescription>
          </DialogHeader>
          <QuizResult
            result={selected}
            hideStartNew
            onStartNew={() => router.push("/interview/mock")}
          />
        </DialogContent>
      </Dialog>
    </Card>
  );
}
