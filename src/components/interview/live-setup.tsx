"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { FileText, Loader2, Mic } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { startInterview } from "@/actions/interview-live";
import { ResumeFileField } from "@/components/resume/resume-file-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { describeField, FieldError } from "@/components/ui/field-error";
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
import { uploadResume } from "@/lib/upload-resume";
import type { InterviewSessionView } from "@/server/interview/session";

/**
 * Setting up a spoken interview.
 *
 * Four fields, and the defaults are chosen so that pressing the button without
 * touching any of them gives a sensible interview — a setup screen that has to
 * be filled in is a setup screen people abandon.
 *
 * With `fromResume` the same fields come with a file, and the interview is
 * about what is in it.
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
  fromResume = false,
  onStarted,
}: {
  defaultRole?: string;
  jobId?: string | null;
  jobTitle?: string | null;
  /** Ask for a resume, and send it to the route that reads one. */
  fromResume?: boolean;
  onStarted?: (session: InterviewSessionView) => void;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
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
    if (fromResume) {
      if (!file) return setStarting(false);
      const result = await uploadResume<{ sessionId: string }>("/api/resume/interview", file, {
        role: values.role,
        category: values.category,
        difficulty: values.difficulty,
        plannedTurns: String(values.plannedTurns ?? 5),
      });
      // The page there picks up whichever interview is in progress. The button
      // stays busy until it has.
      if (unwrapAiResult(result)) router.push("/interview/live");
      else setStarting(false);
      return;
    }
    try {
      const session = unwrapAiResult(await startInterview(values), {
        fallback: "The interview could not be started.",
      });
      if (session) onStarted?.(session);
    } finally {
      setStarting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{fromResume ? "Upload your resume" : "Start a spoken interview"}</CardTitle>
        <CardDescription>
          {fromResume
            ? "The interviewer reads it once, then asks about what you say you have done. You can answer out loud or type."
            : "You speak, the interviewer listens and asks what follows from your answer. Every question is on screen as text too, and you can type an answer instead at any point."}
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
          {fromResume ? (
            <div className="space-y-2">
              <ResumeFileField file={file} onChange={setFile} disabled={starting} />
              <p className="text-sm text-muted-foreground">
                The file is not stored. Your email, phone number and links are taken out before the
                text goes to your AI provider, but your name is not. The questions and your answers
                are saved with the interview.
              </p>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="role">Role you are interviewing for</Label>
            <Input
              id="role"
              placeholder="Senior Backend Engineer"
              autoComplete="off"
              {...describeField("role", errors.role)}
              {...register("role")}
            />
            <FieldError id="role-error" message={errors.role?.message} />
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
                <button
                  type="button"
                  className="w-fit cursor-help rounded-sm text-xs text-muted-foreground underline decoration-dotted underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  What does this cost?
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">
                {fromResume
                  ? "Your own key pays for reading the resume and for every question. Transcribing and speaking use the shared daily allowance, because no provider we support offers audio."
                  : "Each question is one model call, each answer is transcribed, and each question can be spoken aloud. All of it counts against your daily allowance. Audio is the one part that your own API key cannot cover, because no provider we support offers it."}
              </TooltipContent>
            </Tooltip>
          </div>

          <input type="hidden" {...register("jobId")} />

          <Button
            type="submit"
            disabled={starting || (fromResume && !file)}
            className="w-full sm:w-auto"
          >
            {starting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden />
                {fromResume ? "Reading your resume" : "Writing the first question…"}
              </>
            ) : (
              <>
                {fromResume ? <FileText aria-hidden /> : <Mic className="size-4" aria-hidden />}
                Start interview
              </>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
