"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { generateQuiz, saveQuizResult, type SubmittedAnswer } from "@/actions/interview";
import QuizResult from "@/components/interview/quiz-result";
import SourceChips from "@/components/rag/source-chips";
import useFetch from "@/hooks/use-fetch";
import { unwrapAiResult } from "@/lib/ai-result";
import type { QuizAttemptWithAnswers, QuizQuestion } from "@/types/interview";
import { BarLoader } from "react-spinners";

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

  const {
    loading: savingResult,
    fn: saveQuizResultFn,
    data: resultData,
    setData: setResultData,
  } = useFetch<QuizAttemptWithAnswers, [SubmittedAnswer[]]>(saveQuizResult);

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
      await saveQuizResultFn(submitted);
      toast.success("Quiz completed!");
    } catch (error) {
      if (error instanceof Error) {
        toast.error(error.message || "Failed to save quiz results");
      } else {
        toast.error("Failed to save quiz results");
      }
    }
  };

  const startNewQuiz = () => {
    setCurrentQuestion(0);
    setAnswers([]);
    setShowExplanation(false);
    generateQuizFn();
    setResultData(undefined);
  };

  if (generatingQuiz) {
    return <BarLoader className="mt-4" width={"100%"} color="gray" />;
  }

  // Show results if quiz is completed
  if (resultData) {
    return (
      <div className="mx-2">
        <QuizResult result={resultData ?? null} onStartNew={startNewQuiz} hideStartNew={false} />
      </div>
    );
  }

  if (!quizData) {
    return (
      <Card className="mx-2">
        <CardHeader>
          <CardTitle>Ready to test your knowledge?</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">
            This quiz contains 10 questions drawn from your industry, your skills and current
            reporting on your field. Take your time and choose the best answer for each question.
          </p>
        </CardContent>
        <CardFooter>
          <Button onClick={() => generateQuizFn()} className="w-full">
            Start Quiz
          </Button>
        </CardFooter>
      </Card>
    );
  }

  const question = quizData[currentQuestion];

  return (
    <Card className="mx-2">
      <CardHeader>
        <CardTitle>
          Question {currentQuestion + 1} of {quizData.length}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-lg font-medium">{question.question}</p>
        <RadioGroup
          onValueChange={handleAnswer}
          value={answers[currentQuestion]?.toString() ?? ""}
          className="space-y-2"
        >
          {question.options.map((option: string, index: number) => (
            <div key={index} className="flex items-center space-x-2">
              {/* The value is the index, so two identically-worded options
                  remain distinguishable. */}
              <RadioGroupItem value={index.toString()} id={`option-${index}`} />
              <Label htmlFor={`option-${index}`}>{option}</Label>
            </div>
          ))}
        </RadioGroup>

        {showExplanation && (
          <div className="mt-4 rounded-lg bg-muted p-4">
            <p className="font-medium">Explanation:</p>
            <p className="text-muted-foreground">{question.explanation}</p>
          </div>
        )}
      </CardContent>
      <CardFooter className="flex flex-col gap-4">
        {/* What the questions were grounded in, so a user can see the set came
            from real postings and reporting rather than the model's idea of
            the field. */}
        {quiz?.citations.length ? (
          <SourceChips citations={quiz.citations} className="w-full" />
        ) : null}
        <div className="flex w-full justify-between">
          {!showExplanation && (
            <Button
              onClick={() => setShowExplanation(true)}
              variant="outline"
              disabled={!hasAnswered}
            >
              Show Explanation
            </Button>
          )}
          <Button onClick={handleNext} disabled={!hasAnswered || savingResult} className="ml-auto">
            {savingResult && <BarLoader className="mt-4" width={"100%"} color="gray" />}
            {currentQuestion < quizData.length - 1 ? "Next Question" : "Finish Quiz"}
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
