"use client";

import { useEffect, useState } from "react";
import { Flame, Loader2, MessageSquareQuote, Sparkles } from "lucide-react";

import { roastResume, type RoastResult } from "@/actions/resume-roast";
import { AtsPanel, KeywordPanel, scoreTone } from "@/components/resume/ats-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import useFetch from "@/hooks/use-fetch";
import { unwrapAiResult } from "@/lib/ai-result";
import type { RoastTone } from "@/server/ai/prompts/resume-roast";
import type { AtsAudit } from "@/server/resume/ats";
import type { KeywordGapReport } from "@/server/resume/keywords";

/**
 * The teardown page's body.
 *
 * The structural audit and the keyword counts are rendered from the server's
 * own computation before anything is clicked, so the page is useful without
 * spending a token. The model adds the judgement on top.
 */

const SEVERITY_STYLES = {
  HIGH: "border-rose-500/40 bg-rose-500/5",
  MEDIUM: "border-amber-500/40 bg-amber-500/5",
  LOW: "border-muted bg-muted/30",
} as const;

export function RoastView({
  resumeId,
  resumeTitle,
  audit,
  keywords,
  job,
}: {
  resumeId: string;
  resumeTitle: string;
  audit: AtsAudit;
  keywords: KeywordGapReport;
  job: { id: string; title: string; company: string } | null;
}) {
  const [tone, setTone] = useState<RoastTone>("constructive");
  const { loading, fn: run, data: result } = useFetch(roastResume);
  /**
   * The last successful teardown, kept so a failed re-score — out of quota,
   * say — does not wipe the one on screen.
   *
   * Adjusted during render rather than in an effect: React's documented recipe
   * for deriving state from changed data, and the only version of this the
   * compiler does not flag as a cascading render.
   */
  const [roast, setRoast] = useState<RoastResult | null>(null);
  const [seen, setSeen] = useState(result);

  if (result !== seen) {
    setSeen(result);
    if (result?.ok) setRoast(result.data);
  }

  useEffect(() => {
    // Toasting is a side effect, so it stays in an effect — and only for a
    // failure, which carries the real reason: quota, no provider, bad input.
    if (result && !result.ok) {
      unwrapAiResult(result, { fallback: "Could not analyse this resume" });
    }
  }, [result]);

  // The model's verdict can only be as current as the text it was given, so
  // the deterministic half shown alongside it comes from the same request.
  const shownAudit = roast?.audit ?? audit;
  const shownKeywords = roast?.keywords ?? keywords;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{resumeTitle}</h1>
          <p className="text-sm text-muted-foreground">
            {job ? (
              <>
                Scored against <span className="font-medium text-foreground">{job.title}</span> at{" "}
                {job.company}
              </>
            ) : (
              "Scored against the roles you are targeting"
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* A toggle, not a hidden setting: being roasted without asking for
              it is not feedback. */}
          <div className="inline-flex rounded-md bg-muted p-0.5">
            {(
              [
                ["constructive", "Constructive", Sparkles],
                ["brutal", "Brutal", Flame],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                onClick={() => setTone(value)}
                aria-pressed={tone === value}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm transition-colors ${
                  tone === value ? "bg-background shadow-sm" : "text-muted-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          <Button
            onClick={() => run(resumeId, { tone, jobId: job?.id ?? null })}
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <MessageSquareQuote className="mr-2 h-4 w-4" />
            )}
            {roast ? "Score again" : "Score this resume"}
          </Button>
        </div>
      </div>

      {roast ? <Scores roast={roast} /> : null}

      {roast ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">The verdict</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="leading-relaxed">{roast.verdict}</p>

            {roast.roast ? (
              <blockquote className="border-l-2 border-rose-500/60 pl-4 text-sm italic">
                {roast.roast}
              </blockquote>
            ) : null}

            {roast.strengths.length > 0 ? (
              <div>
                <p className="mb-1.5 text-sm font-medium">What works</p>
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {roast.strengths.map((strength) => (
                    <li key={strength}>— {strength}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {roast ? <Issues issues={roast.issues} /> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <AtsPanel audit={shownAudit} />
        <KeywordPanel keywords={shownKeywords} />
      </div>

      {roast ? <Sections sections={roast.sections} /> : null}
    </div>
  );
}

function Scores({ roast }: { roast: RoastResult }) {
  const scores = [
    { label: "Overall", value: roast.overallScore, hint: "Writing and structure, blended" },
    { label: "Writing", value: roast.writingScore, hint: "How it reads to a screener" },
    { label: "ATS", value: roast.atsScore, hint: "Structural checks, computed" },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {scores.map((score) => (
        <Card key={score.label}>
          <CardContent className="pt-6">
            <div className={`text-4xl font-semibold tabular-nums ${scoreTone(score.value)}`}>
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

function Issues({ issues }: { issues: RoastResult["issues"] }) {
  if (issues.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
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
              <Badge variant="outline" className="text-xs">
                {issue.severity}
              </Badge>
              <span className="text-xs tracking-wide text-muted-foreground uppercase">
                {issue.section}
              </span>
            </div>

            <p className="font-medium">{issue.problem}</p>
            <p className="mt-1 text-sm text-muted-foreground">{issue.fix}</p>

            {issue.before || issue.after ? (
              <div className="mt-3 space-y-2 text-sm">
                {issue.before ? (
                  <div className="rounded border border-rose-500/30 bg-rose-500/5 p-2.5">
                    <div className="mb-1 text-xs text-muted-foreground uppercase">Now</div>
                    <div className="line-through decoration-rose-500/40">{issue.before}</div>
                  </div>
                ) : null}
                {issue.after ? (
                  <div className="rounded border border-emerald-500/30 bg-emerald-500/5 p-2.5">
                    <div className="mb-1 text-xs text-muted-foreground uppercase">Instead</div>
                    <div>{issue.after}</div>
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

function Sections({ sections }: { sections: RoastResult["sections"] }) {
  return (
    <Card>
      <CardHeader className="pb-3">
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
              <span className="font-medium capitalize">{section.section}</span>
              <span className="text-muted-foreground"> — {section.comment}</span>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
