"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Mic } from "lucide-react";
import { useState } from "react";

import { startInterview } from "@/actions/interview-live";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { unwrapAiResult } from "@/lib/ai-result";
import { interviewSetupSchema, type InterviewSetupOutput } from "@/lib/schema";
import type { InterviewSessionView } from "@/server/interview/session";

/**
 * Setting up a spoken interview.
 *
 * Four fields, and the defaults are chosen so that pressing the button without
 * touching any of them gives a sensible interview — a setup screen that has to
 * be filled in is a setup screen people abandon.
 */

const CATEGORIES = [
  { value: "TECHNICAL", label: "Technical", hint: "How things work, and why." },
  {
    value: "BEHAVIOURAL",
    label: "Behavioural",
    hint: "Past situations, and what you did in them.",
  },
  {
    value: "SYSTEM_DESIGN",
    label: "System design",
    hint: "One system, then its trade-offs.",
  },
  { value: "ROLE_SPECIFIC", label: "Role-specific", hint: "The day-to-day of the job." },
] as const;

const DIFFICULTIES = [
  { value: "EASY", label: "Early career" },
  { value: "MEDIUM", label: "Mid-level" },
  { value: "HARD", label: "Senior" },
] as const;

export default function LiveSetup({
  defaultRole,
  jobId,
  jobTitle,
  onStarted,
}: {
  defaultRole?: string;
  jobId?: string | null;
  jobTitle?: string | null;
  onStarted: (session: InterviewSessionView) => void;
}) {
  const [starting, setStarting] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<InterviewSetupOutput>({
    resolver: zodResolver(interviewSetupSchema),
    defaultValues: {
      role: defaultRole ?? "",
      category: "TECHNICAL",
      difficulty: "MEDIUM",
      jobId: jobId ?? null,
      plannedTurns: 5,
    },
  });

  const category = watch("category");
  const difficulty = watch("difficulty");
  const plannedTurns = watch("plannedTurns");

  const onSubmit = async (values: InterviewSetupOutput) => {
    setStarting(true);
    try {
      const session = unwrapAiResult(await startInterview(values), {
        fallback: "The interview could not be started.",
      });
      if (session) onStarted(session);
    } finally {
      setStarting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Start a spoken interview</CardTitle>
        <CardDescription>
          You speak, the interviewer listens and asks what follows from your answer. Every question
          is on screen as text too, and you can type an answer instead at any point.
          {jobTitle ? (
            <>
              {" "}
              Grounded in the posting for <strong>{jobTitle}</strong>.
            </>
          ) : null}
        </CardDescription>
      </CardHeader>

      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="role">Role you are interviewing for</Label>
            <Input
              id="role"
              placeholder="Senior Backend Engineer"
              autoComplete="off"
              aria-describedby={errors.role ? "role-error" : undefined}
              {...register("role")}
            />
            {errors.role ? (
              <p id="role-error" className="text-sm text-destructive">
                {errors.role.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="category">Kind of interview</Label>
              <Select
                value={category}
                onValueChange={(value) =>
                  setValue("category", value as InterviewSetupOutput["category"])
                }
              >
                <SelectTrigger id="category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {CATEGORIES.find((option) => option.value === category)?.hint}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="difficulty">Level</Label>
              <Select
                value={difficulty}
                onValueChange={(value) =>
                  setValue("difficulty", value as InterviewSetupOutput["difficulty"])
                }
              >
                <SelectTrigger id="difficulty">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DIFFICULTIES.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="plannedTurns">Questions</Label>
            <Select
              value={String(plannedTurns ?? 5)}
              onValueChange={(value) => setValue("plannedTurns", Number(value))}
            >
              <SelectTrigger id="plannedTurns" className="sm:w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[3, 5, 8].map((count) => (
                  <SelectItem key={count} value={String(count)}>
                    {count} questions
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* The cost is worth stating up front: it is the user's own daily
                allowance, and a spoken interview is the most expensive thing
                in the app per minute. */}
            <Tooltip>
              <TooltipTrigger asChild>
                <p className="w-fit cursor-help text-xs text-muted-foreground underline decoration-dotted">
                  What does this cost?
                </p>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">
                Each question is one model call, each answer is transcribed, and each question can
                be spoken aloud — all against your daily allowance. Audio is the one part that your
                own API key cannot cover, because no provider we support offers it.
              </TooltipContent>
            </Tooltip>
          </div>

          <input type="hidden" {...register("jobId")} />

          <Button type="submit" disabled={starting} className="w-full sm:w-auto">
            {starting ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                Writing the first question…
              </>
            ) : (
              <>
                <Mic className="mr-2 size-4" aria-hidden />
                Start interview
              </>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
