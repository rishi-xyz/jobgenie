"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { generateQuiz, saveQuizResult, type SubmittedAnswer } from "@/actions/interview";
import QuizResult from "@/components/interview/quiz-result";
import SourceChips from "@/components/rag/source-chips";
import useFetch from "@/hooks/use-fetch";
import { unwrapAiResult } from "@/lib/ai-result";
import type { QuizAttemptWithAnswers, QuizQuestion } from "@/types/interview";

export default function Quiz() {
  const [currentQuestion, setCurrentQuestion] = useState(0);
  // Option *indices*, not option text. The server now supplies correctIndex,
  // so nothing in this flow has to match answer strings any more.
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [showExplanation, setShowExplanation] = useState(false);

  const { loading: generatingQuiz, fn: generateQuizFn, data: quizResult } = useFetch(generateQuiz);

  // The action returns a typed result so a quota message survives to the
  // client; unwrap it once here and the rest of the component is unchanged.
  const quiz = quizResult?.ok ? quizResult.data : undefined;
  const quizData: QuizQuestion[] | undefined = quiz?.questions;

  const [savingResult, setSavingResult] = useState(false);
  const [resultData, setResultData] = useState<QuizAttemptWithAnswers | null>(null);

  // A failed generation surfaces its real reason — out of tokens, no provider
  // configured, input blocked — rather than a bare "failed" toast. In an
  // effect, not during render: toasting is a side effect and would fire twice
  // under Strict Mode's double render.
  useEffect(() => {
    if (quizResult && !quizResult.ok) {
      unwrapAiResult(quizResult, { fallback: "Failed to generate the quiz" });
    }
  }, [quizResult]);

  // `answers` is seeded from the generated quiz but then edited by the user, so
  // it has to stay state. Resetting it during render when quizData changes is
  // React's documented recipe for adjusting state on a prop/data change; the
  // previous useEffect + setState caused an extra render pass and is flagged by
  // React Compiler. The array must be pre-filled, not sparse: scoreQuiz uses
  // answers.forEach, which skips holes.
  const [seededFrom, setSeededFrom] = useState<typeof quizData>(undefined);
  if (quizData !== seededFrom) {
    setSeededFrom(quizData);
    setAnswers(new Array(quizData?.length ?? 0).fill(null));
  }

  const handleAnswer = (value: string) => {
    const selectedIndex = Number(value);
    const newAnswers = [...answers];
    newAnswers[currentQuestion] = Number.isInteger(selectedIndex) ? selectedIndex : null;
    setAnswers(newAnswers);
  };

  /** An unanswered question is null, and 0 is a valid answer — so test for null. */
  const hasAnswered = answers[currentQuestion] != null;

  const handleNext = () => {
    if (!quizData) return;
    if (currentQuestion < quizData.length - 1) {
      setCurrentQuestion(currentQuestion + 1);
      setShowExplanation(false);
    } else {
      finishQuiz();
    }
  };

  const finishQuiz = async () => {
    if (!quizData) return;
    setSavingResult(true);
    try {
      // Each answer is sent as a structured object with the option index. The
      // old code sent `answers.join(",")` and the server then indexed that
      // string by position, persisting a single character per question and
      // recomputing isCorrect as almost always false. Scoring now happens
      // server-side from these indices.
      const submitted: SubmittedAnswer[] = quizData.map((question, index) => ({
        prompt: question.question,
        options: question.options,
        correctIndex: question.correctIndex,
        selectedIndex: answers[index] ?? null,
      }));
      // Called directly rather than through useFetch, which catches the error
      // itself: a failed save was followed by a "Quiz completed!" toast.
      setResultData(await saveQuizResult(submitted));
    } catch (error) {
      toast.error(
        (error instanceof Error && error.message) ||
          "Your answers could not be saved. Try finishing again.",
      );
    } finally {
      setSavingResult(false);
    }
  };

  const startNewQuiz = () => {
    setCurrentQuestion(0);
    setAnswers([]);
    setShowExplanation(false);
    setResultData(null);
    void generateQuizFn();
  };

  if (generatingQuiz) {
    return (
      <Card role="status">
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Writing ten questions for you. This can take up to a minute.
          </p>
          <Skeleton className="h-6 w-3/4" />
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-12 w-full rounded-lg" />
          ))}
        </CardContent>
      </Card>
    );
  }

  // Show results if quiz is completed
  if (resultData) {
    return <QuizResult result={resultData} onStartNew={startNewQuiz} />;
  }

  if (!quizData) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Before you start</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="max-w-prose text-muted-foreground">
            The questions are written for you from your industry, your skills and current reporting
            on your field. There is no time limit, and the result is saved so you can review it
            later.
          </p>
          <Button onClick={() => generateQuizFn()}>Start Quiz</Button>
        </CardContent>
      </Card>
    );
  }

  const question = quizData[currentQuestion];
  const last = currentQuestion === quizData.length - 1;

  return (
    <Card>
      <CardHeader className="gap-3">
        <p className="text-sm text-muted-foreground">
          Question {currentQuestion + 1} of {quizData.length}
        </p>
        <Progress
          value={((currentQuestion + 1) / quizData.length) * 100}
          aria-label={`Question ${currentQuestion + 1} of ${quizData.length}`}
        />
      </CardHeader>
      <CardContent className="space-y-5">
        <h2 id="quiz-question" className="text-lg leading-snug font-semibold">
          {question.question}
        </h2>
        <RadioGroup
          // Remounted per question, so focus and roving tabindex start again.
          key={currentQuestion}
          aria-labelledby="quiz-question"
          onValueChange={handleAnswer}
          value={answers[currentQuestion]?.toString() ?? ""}
          className="gap-2"
        >
          {question.options.map((option: string, index: number) => (
            // The whole row is the label, so the whole row is the target.
            <Label
              key={index}
              htmlFor={`option-${index}`}
              className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 leading-snug font-normal transition-colors hover:bg-accent has-data-[state=checked]:border-primary has-data-[state=checked]:bg-accent"
            >
              {/* The value is the index, so two identically-worded options
                  remain distinguishable. */}
              <RadioGroupItem value={index.toString()} id={`option-${index}`} />
              {option}
            </Label>
          ))}
        </RadioGroup>

        {showExplanation && (
          <div role="status" className="rounded-lg bg-muted p-4 text-sm">
            <p className="font-medium">Explanation</p>
            <p className="mt-1 leading-relaxed text-muted-foreground">{question.explanation}</p>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          {!showExplanation && (
            <Button
              onClick={() => setShowExplanation(true)}
              variant="outline"
              disabled={!hasAnswered}
            >
              Show explanation
            </Button>
          )}
          <Button onClick={handleNext} disabled={!hasAnswered || savingResult}>
            {savingResult ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {last ? "Finish quiz" : "Next question"}
          </Button>
        </div>
      </CardContent>
      {/* What the questions were grounded in, so a user can see the set came
          from real postings and reporting rather than the model's idea of
          the field. */}
      {quiz?.citations.length ? (
        <CardFooter className="border-t pt-5">
          <SourceChips citations={quiz.citations} className="w-full" />
        </CardFooter>
      ) : null}
    </Card>
  );
}
