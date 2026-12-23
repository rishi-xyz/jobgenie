"use client";

import { EyeOff, Flame, KeyRound, Loader2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { AtsPanel, KeywordPanel, scoreTone } from "@/components/resume/ats-panel";
import { ResumeFileField } from "@/components/resume/resume-file-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { uploadResume } from "@/lib/upload-resume";
import { humanize } from "@/lib/utils";
import type { RoastTone } from "@/server/ai/prompts/resume-roast";
import type { ResumeReport, Roast } from "@/server/resume/roast";
import type { ResumeNotes } from "@/server/resume/upload";

/**
 * Upload a resume, get an opinion on it.
 *
 * The report lives in this component and nowhere else: the server keeps
 * neither the file nor what was said about it, and the page says so before
 * anyone relies on coming back to it.
 */

const SEVERITY_STYLES = {
  HIGH: "border-destructive/40 bg-destructive/5",
  MEDIUM: "border-warning/40 bg-warning/5",
  LOW: "border-muted bg-muted/30",
} as const;

const SEVERITY_LABELS = { HIGH: "Fix first", MEDIUM: "Worth fixing", LOW: "Minor" } as const;

const TONES = [
  { value: "brutal", label: "Roast me", icon: Flame },
  { value: "constructive", label: "Go easy", icon: Sparkles },
] as const satisfies { value: RoastTone; label: string; icon: typeof Flame }[];

export function RoastView({ jobId }: { jobId: string | null }) {
  const [file, setFile] = useState<File | null>(null);
  const [tone, setTone] = useState<RoastTone>("brutal");
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<ResumeReport | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const run = async () => {
    if (!file) return;
    setLoading(true);
    const result = await uploadResume<ResumeReport>("/api/resume/roast", file, {
      tone,
      ...(jobId ? { jobId } : {}),
    });
    setLoading(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    setReport(result.data);
    // After React has put it on the page. Focus moves too, so a screen reader
    // starts reading at the result.
    requestAnimationFrame(() => {
      resultRef.current?.focus({ preventScroll: true });
      resultRef.current?.scrollIntoView({ block: "start" });
    });
  };

  const roast = report?.roast.ok ? report.roast.data : null;

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="space-y-5">
          <ResumeFileField file={file} onChange={setFile} disabled={loading} />

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Tone of the feedback"
              className="inline-flex rounded-full bg-muted p-1"
            >
              {TONES.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTone(value)}
                  aria-pressed={tone === value}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:py-2.5 ${
                    tone === value ? "bg-card font-medium shadow-sm" : "text-muted-foreground"
                  }`}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
            <Button onClick={run} disabled={loading || !file}>
              {loading ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {loading ? "Reading your resume" : "Get the verdict"}
            </Button>
            {loading ? (
              <p role="status" className="text-sm text-muted-foreground">
                This can take up to a minute.
              </p>
            ) : null}
          </div>

          <p className="max-w-prose text-sm text-muted-foreground">
            Your file is read once and not stored. Your email, phone number and links are taken out
            before the text goes to an AI provider, but your name is not. The result is not saved
            either, so keep this page open while you use it.
          </p>
        </CardContent>
      </Card>

      {report ? (
        <div
          ref={resultRef}
          tabIndex={-1}
          aria-label="Your result"
          role="region"
          className="scroll-mt-20 space-y-6 outline-none"
        >
          <Notes notes={report.notes} />

          {!report.roast.ok ? (
            <Card className="border-warning/50">
              <CardHeader>
                <CardTitle className="text-base">The verdict did not come through</CardTitle>
                <CardDescription>
                  {report.roast.message} The checks below do not need AI, so they are complete.
                </CardDescription>
              </CardHeader>
              {report.roast.byokWouldHelp ? (
                <CardContent>
                  <Button asChild variant="outline" size="sm">
                    <Link href="/settings/models">
                      <KeyRound aria-hidden="true" />
                      Manage API keys
                    </Link>
                  </Button>
                </CardContent>
              ) : null}
            </Card>
          ) : null}

          {roast ? (
            <>
              {roast.roast ? (
                <blockquote className="rounded-2xl bg-deep p-6 text-deep-foreground sm:p-8">
                  <Flame className="size-6 text-marker" aria-hidden="true" />
                  <p className="mt-3 max-w-prose font-display text-xl leading-snug font-semibold sm:text-2xl">
                    {roast.roast}
                  </p>
                </blockquote>
              ) : null}

              <Scores roast={roast} atsScore={report.audit.score} />

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">The honest opinion</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="max-w-prose leading-relaxed">{roast.verdict}</p>
                  {roast.strengths.length > 0 ? (
                    <div>
                      <p className="mb-1.5 text-sm font-medium">What works</p>
                      <ul className="max-w-prose list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                        {roast.strengths.map((strength) => (
                          <li key={strength}>{strength}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <Issues issues={roast.issues} />
            </>
          ) : null}

          <div className="grid items-start gap-6 lg:grid-cols-2">
            <AtsPanel audit={report.audit} />
            <KeywordPanel keywords={report.keywords} />
          </div>

          {roast ? <Sections sections={roast.sections} /> : null}
        </div>
      ) : null}
    </div>
  );
}

/** What was left out of the reading, so nobody is judged on text they cannot find. */
function Notes({ notes }: { notes: ResumeNotes }) {
  if (!notes.hiddenText && !notes.truncated && notes.removed.length === 0) return null;

  return (
    <Card className="border-warning/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <EyeOff className="size-4" aria-hidden="true" />
          Some of the file was left out
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {notes.removed.length > 0 ? (
          <div>
            <p>
              These lines read like instructions to an AI, so they were not used. An employer who
              finds them may think less of you for it.
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
              {notes.removed.map((line) => (
                <li key={line} className="wrap-break-word">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {notes.hiddenText ? (
          <p>There is text in the file that is too small to read or sits off the page.</p>
        ) : null}
        {notes.truncated ? <p>The file is very long, so only the first part was read.</p> : null}
      </CardContent>
    </Card>
  );
}

function Scores({ roast, atsScore }: { roast: Roast; atsScore: number }) {
  const scores = [
    { label: "Overall", value: roast.overallScore, hint: "Writing and structure, blended" },
    { label: "Writing", value: roast.writingScore, hint: "How it reads to a screener" },
    { label: "ATS", value: atsScore, hint: "The checks below, computed" },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {scores.map((score) => (
        <Card key={score.label}>
          <CardContent>
            <div
              className={`font-display text-4xl font-bold tabular-nums ${scoreTone(score.value)}`}
            >
              {score.value}
            </div>
            <div className="mt-1 text-sm font-medium">{score.label}</div>
            <div className="text-xs text-muted-foreground">{score.hint}</div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function Issues({ issues }: { issues: Roast["issues"] }) {
  if (issues.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Fix these, worst first</CardTitle>
        <CardDescription>
          Rewrites quote your own words, so you can find the line being changed.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {issues.map((issue, index) => (
          <div
            key={`${issue.section}-${index}`}
            className={`rounded-lg border p-4 ${SEVERITY_STYLES[issue.severity]}`}
          >
            <div className="mb-2 flex items-center gap-2">
              <Badge variant="outline">{SEVERITY_LABELS[issue.severity]}</Badge>
              <span className="text-sm text-muted-foreground">{humanize(issue.section)}</span>
            </div>

            <p className="font-medium">{issue.problem}</p>
            <p className="mt-1 text-sm text-muted-foreground">{issue.fix}</p>

            {issue.before || issue.after ? (
              <div className="mt-3 space-y-2 text-sm">
                {issue.before ? (
                  <div className="rounded border border-destructive/30 bg-destructive/5 p-2.5">
                    <div className="mb-1 text-xs text-muted-foreground">Now</div>
                    <div className="text-muted-foreground line-through">{issue.before}</div>
                  </div>
                ) : null}
                {issue.after ? (
                  <div className="rounded border border-success/30 bg-success/5 p-2.5">
                    <div className="mb-1 text-xs text-muted-foreground">Instead</div>
                    <div>
                      <span className="marker">{issue.after}</span>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function Sections({ sections }: { sections: Roast["sections"] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Section by section</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2.5">
        {sections.map((section) => (
          <div key={section.section} className="flex items-start gap-3 text-sm">
            <span
              className={`w-10 shrink-0 text-right font-semibold tabular-nums ${scoreTone(
                section.grade * 10,
              )}`}
            >
              {section.grade}/10
            </span>
            <div>
              <p className="font-medium">{humanize(section.section)}</p>
              <p className="text-muted-foreground">{section.comment}</p>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
