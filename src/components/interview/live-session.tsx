"use client";

import {
  AlertTriangle,
  Keyboard,
  Loader2,
  Mic,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { discardInterview, finishInterview } from "@/actions/interview-live";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { RECORDER_ERRORS, useRecorder } from "@/hooks/use-recorder";
import { unwrapAiResult } from "@/lib/ai-result";
import { cn } from "@/lib/utils";
import type { InterviewSessionView, InterviewTurnView } from "@/server/interview/session";

/**
 * A spoken interview, in progress.
 *
 * The design rule throughout: **the voice is an enhancement, the text is the
 * feature.** Every question is on screen before it is spoken, every answer is
 * shown as it was transcribed, and the typed path is one click away rather
 * than a fallback for an error state. That is not only accessibility — a user
 * in an open-plan office has the same need as a user with no microphone, and a
 * transcription mishearing "Postgres" as "post press" is something they must
 * be able to see.
 *
 * Audio is fetched per turn and cached by turn id for the life of the page, so
 * replaying a question is free; synthesis is charged per call.
 */

const MAX_ANSWER_SECONDS = 180;

type Phase = "idle" | "recording" | "sending" | "finishing";

export default function LiveSession({
  session: initialSession,
  onUpdated,
  onFinished,
}: {
  session: InterviewSessionView;
  onUpdated: (session: InterviewSessionView) => void;
  onFinished: (session: InterviewSessionView) => void;
}) {
  const [turns, setTurns] = useState<InterviewTurnView[]>(initialSession.turns);
  const [questionNumber, setQuestionNumber] = useState(initialSession.questionNumber);
  const [readyToFinish, setReadyToFinish] = useState(initialSession.readyToFinish);
  const [phase, setPhase] = useState<Phase>("idle");
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [muted, setMuted] = useState(false);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [status, setStatus] = useState("");

  const router = useRouter();

  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** turnId -> object URL, so a replay never pays for synthesis twice. */
  const audioCache = useRef<Map<string, string>>(new Map());
  const spokenRef = useRef<Set<string>>(new Set());
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const currentQuestion = [...turns].reverse().find((turn) => turn.role === "INTERVIEWER") ?? null;
  const answers = turns.filter((turn) => turn.role === "CANDIDATE");

  // Object URLs outlive the component unless revoked, and each one pins a few
  // hundred kilobytes of audio in memory.
  useEffect(() => {
    const cache = audioCache.current;
    return () => {
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  const fetchSpeech = useCallback(async (turnId: string): Promise<string | null> => {
    const cached = audioCache.current.get(turnId);
    if (cached) return cached;

    try {
      const response = await fetch("/api/interview/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turnId }),
      });
      if (!response.ok) return null;

      const url = URL.createObjectURL(await response.blob());
      audioCache.current.set(turnId, url);
      return url;
    } catch {
      // Speech is optional by design: the question is already readable.
      return null;
    }
  }, []);

  const play = useCallback(
    async (turnId: string) => {
      const url = await fetchSpeech(turnId);
      const element = audioRef.current;
      if (!url || !element) return;

      element.src = url;
      try {
        await element.play();
        setNeedsGesture(false);
      } catch {
        /**
         * Autoplay was refused. This happens on the first question when the
         * session was restored from the database rather than just started, so
         * the page has had no user gesture yet. Showing a play button is the
         * honest response; retrying would be refused the same way.
         */
        setNeedsGesture(true);
      }
    },
    [fetchSpeech],
  );

  // Speak each new question once. `spokenRef` rather than an effect dependency
  // on the turn list, so re-renders during recording do not replay it.
  useEffect(() => {
    if (muted || !currentQuestion) return;
    if (spokenRef.current.has(currentQuestion.id)) return;

    spokenRef.current.add(currentQuestion.id);
    void play(currentQuestion.id);
  }, [currentQuestion, muted, play]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [turns.length]);

  // --- sending an answer --------------------------------------------------

  const submit = useCallback(
    async (payload: { blob?: Blob; mimeType?: string; durationMs?: number; text?: string }) => {
      setPhase("sending");
      setStatus(payload.text ? "Sending your answer." : "Transcribing your answer.");

      const form = new FormData();
      form.set("sessionId", initialSession.id);
      if (payload.blob) {
        // The filename matters: some providers sniff the container from it.
        const extension = payload.mimeType?.includes("mp4") ? "mp4" : "webm";
        form.set("audio", payload.blob, `answer.${extension}`);
        if (payload.durationMs) form.set("audioMs", String(Math.round(payload.durationMs)));
      } else {
        form.set("text", payload.text ?? "");
      }

      try {
        const response = await fetch("/api/interview/answer", { method: "POST", body: form });
        const body = (await response.json()) as {
          error?: string;
          recover?: boolean;
          transcript?: string;
          nextQuestion?: string | null;
          turns?: InterviewTurnView[];
          questionNumber?: number;
          readyToFinish?: boolean;
        };

        if (!response.ok) {
          toast.error(body.error ?? "That answer could not be sent.", {
            duration: 10_000,
            ...(response.status === 429
              ? {
                  action: {
                    label: "Add a key",
                    onClick: () => router.push("/settings/models"),
                  },
                }
              : {}),
          });
          if (body.recover) window.location.reload();
          setStatus("");
          setPhase("idle");
          return;
        }

        setTurns(body.turns ?? []);
        setQuestionNumber(body.questionNumber ?? questionNumber);
        setReadyToFinish(Boolean(body.readyToFinish));
        setTyped("");
        setStatus(
          body.nextQuestion
            ? "The interviewer asked the next question."
            : "That was the last question.",
        );
      } catch {
        toast.error("The answer could not be sent. Check your connection and try again.");
        setStatus("");
      } finally {
        setPhase("idle");
      }
    },
    [initialSession.id, questionNumber, router],
  );

  /**
   * The recorder's auto-stop has to call `stopAndSend`, and `stopAndSend` has
   * to call the recorder — so one of them goes through a ref. The ref is
   * assigned on every render, which is what keeps the timer calling the
   * current closure rather than the one from the first render.
   */
  const stopAndSendRef = useRef<() => void>(() => {});

  const recorder = useRecorder({
    maxSeconds: MAX_ANSWER_SECONDS,
    onAutoStop: () => {
      toast.info("That is the longest answer we can transcribe — sending what you said.");
      stopAndSendRef.current();
    },
  });

  const stopAndSend = useCallback(async () => {
    const recorded = await recorder.stop();
    if (!recorded) {
      setStatus("");
      setPhase("idle");
      toast.error("Nothing was recorded. Try again, or type your answer.");
      return;
    }
    await submit({
      blob: recorded.blob,
      mimeType: recorded.mimeType,
      durationMs: recorded.durationMs,
    });
  }, [recorder, submit]);

  useEffect(() => {
    stopAndSendRef.current = () => {
      void stopAndSend();
    };
  }, [stopAndSend]);

  const startRecording = async () => {
    // Stop the question playing over the answer: the microphone would pick it
    // up, and echo cancellation is not reliable across devices.
    audioRef.current?.pause();

    const started = await recorder.start();
    if (!started) {
      setTyping(true);
      return;
    }
    setPhase("recording");
    setStatus("Recording. Press stop when you have finished answering.");
  };

  const finish = async () => {
    setPhase("finishing");
    const result = unwrapAiResult(await finishInterview(initialSession.id), {
      fallback: "The debrief could not be written.",
    });
    setPhase("idle");
    if (result) onFinished(result);
  };

  const discard = async () => {
    recorder.cancel();
    await discardInterview(initialSession.id);
    onUpdated({ ...initialSession, status: "ABANDONED" });
  };

  const busy = phase === "sending" || phase === "finishing";
  const recorderMessage = recorder.error ? RECORDER_ERRORS[recorder.error] : null;

  return (
    <div className="space-y-6">
      {/* Playback target. `preload="none"` because the src is swapped per
          question and set only when there is something to play. */}
      <audio ref={audioRef} preload="none" className="sr-only" />

      {/*
        One polite live region for the whole flow. Recording and transcription
        are states a sighted user reads off the button; without this they are
        invisible to a screen reader, which is the user most likely to be
        relying on the spoken question in the first place.
      */}
      <p aria-live="polite" className="sr-only">
        {status}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Badge variant="secondary">
            Question {Math.min(questionNumber, initialSession.plannedTurns)} of{" "}
            {initialSession.plannedTurns}
          </Badge>
          <span className="text-sm text-muted-foreground">{initialSession.role}</span>
        </div>

        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMuted((previous) => !previous);
                  if (!muted) audioRef.current?.pause();
                }}
                aria-pressed={muted}
              >
                {muted ? (
                  <VolumeX className="size-4" aria-hidden />
                ) : (
                  <Volume2 className="size-4" aria-hidden />
                )}
                <span className="sr-only">
                  {muted ? "Turn the interviewer's voice on" : "Turn the interviewer's voice off"}
                </span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {muted
                ? "Questions are text only. Turning the voice on costs tokens per question."
                : "Mute the interviewer. The questions stay on screen, and nothing is spent on speech."}
            </TooltipContent>
          </Tooltip>

          <Button variant="ghost" size="sm" onClick={discard} disabled={busy}>
            <Trash2 className="size-4" aria-hidden />
            <span className="sr-only sm:not-sr-only sm:ml-2">Discard</span>
          </Button>
        </div>
      </div>

      <Progress
        value={(answers.length / initialSession.plannedTurns) * 100}
        aria-label={`${answers.length} of ${initialSession.plannedTurns} questions answered`}
      />

      {/* --- the current question ------------------------------------------ */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium tracking-wide text-muted-foreground uppercase">
            Interviewer
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-lg leading-relaxed">
            {currentQuestion?.text ?? "Waiting for the next question…"}
          </p>

          {currentQuestion && (needsGesture || muted) ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setMuted(false);
                setNeedsGesture(false);
                void play(currentQuestion.id);
              }}
            >
              <Volume2 className="mr-2 size-4" aria-hidden />
              {needsGesture ? "Play the question" : "Hear it"}
            </Button>
          ) : null}
        </CardContent>
      </Card>

      {/* --- answering ----------------------------------------------------- */}
      {recorderMessage ? (
        <p className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          {recorderMessage}
        </p>
      ) : null}

      {typing ? (
        <div className="space-y-3">
          <Textarea
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="Type your answer…"
            rows={5}
            disabled={busy}
            aria-label="Your answer"
          />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => submit({ text: typed })} disabled={busy || !typed.trim()}>
              {busy ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden /> : null}
              Send answer
            </Button>
            <Button variant="ghost" onClick={() => setTyping(false)} disabled={busy}>
              <Mic className="mr-2 size-4" aria-hidden />
              Speak instead
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {phase === "recording" ? (
            <Button onClick={stopAndSend} variant="destructive">
              <Square className="mr-2 size-4" aria-hidden />
              Stop and send
            </Button>
          ) : (
            <Button onClick={startRecording} disabled={busy || !currentQuestion}>
              {phase === "sending" ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                  Transcribing…
                </>
              ) : (
                <>
                  <Mic className="mr-2 size-4" aria-hidden />
                  Answer out loud
                </>
              )}
            </Button>
          )}

          {phase === "recording" ? (
            <span
              className={cn(
                "flex items-center gap-2 text-sm tabular-nums",
                recorder.elapsedSeconds > MAX_ANSWER_SECONDS - 20
                  ? "font-medium text-destructive"
                  : "text-muted-foreground",
              )}
            >
              <span className="size-2 animate-pulse rounded-full bg-destructive" aria-hidden />
              {formatSeconds(recorder.elapsedSeconds)} / {formatSeconds(MAX_ANSWER_SECONDS)}
            </span>
          ) : (
            <Button variant="ghost" onClick={() => setTyping(true)} disabled={busy}>
              <Keyboard className="mr-2 size-4" aria-hidden />
              Type instead
            </Button>
          )}
        </div>
      )}

      {readyToFinish ? (
        <Card className="border-primary/40">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
            <p className="text-sm">
              That is every question. Finish to get the debrief: a score, what you showed, and what
              to work on.
            </p>
            <Button onClick={finish} disabled={busy}>
              {phase === "finishing" ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                  Writing the debrief…
                </>
              ) : (
                "Finish and get feedback"
              )}
            </Button>
          </CardContent>
        </Card>
      ) : answers.length > 0 ? (
        <Button variant="link" className="h-auto p-0 text-xs" onClick={finish} disabled={busy}>
          End early and get feedback on the {answers.length}{" "}
          {answers.length === 1 ? "answer" : "answers"} so far
        </Button>
      ) : null}

      {/* --- the transcript ------------------------------------------------ */}
      {turns.length > 1 ? (
        <section className="space-y-4" aria-label="Interview transcript">
          <h2 className="text-sm font-medium tracking-wide text-muted-foreground uppercase">
            So far
          </h2>
          <ol className="space-y-4">
            {turns.slice(0, -1).map((turn) => (
              <li key={turn.id} className="space-y-2">
                <div
                  className={cn(
                    "rounded-lg border p-3 text-sm",
                    turn.role === "CANDIDATE" ? "bg-muted/40" : "bg-background",
                  )}
                >
                  <p className="mb-1 text-xs font-medium text-muted-foreground">
                    {turn.role === "CANDIDATE" ? "You" : "Interviewer"}
                  </p>
                  <p className="leading-relaxed">{turn.text}</p>
                  {turn.audioMs ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Spoken for {formatSeconds(Math.round(turn.audioMs / 1_000))}, transcribed
                      automatically
                    </p>
                  ) : null}
                </div>

                {turn.score !== null && turn.role === "CANDIDATE" ? (
                  <div className="ml-3 space-y-1 border-l-2 pl-3">
                    <p className="text-xs font-medium">Scored {turn.score} / 100</p>
                    {turn.feedback ? (
                      <p className="text-sm text-muted-foreground">{turn.feedback}</p>
                    ) : null}
                    {turn.missed.length > 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Not covered: {turn.missed.join("; ")}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
          <div ref={transcriptEndRef} />
        </section>
      ) : null}
    </div>
  );
}

function formatSeconds(total: number): string {
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
