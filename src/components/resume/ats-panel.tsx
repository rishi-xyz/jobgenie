"use client";

import { AlertTriangle, Check, Info, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { AtsAudit } from "@/server/resume/ats";
import type { KeywordGapReport } from "@/server/resume/keywords";

/**
 * The free half of the teardown.
 *
 * Everything here is computed in code, the structural checks and the keyword
 * counts, so it is still there when the model fails or the daily quota is gone.
 */

export function scoreTone(score: number): string {
  if (score >= 80) return "text-success";
  if (score >= 60) return "text-warning";
  return "text-destructive";
}

export function AtsPanel({ audit }: { audit: AtsAudit }) {
  const failed = audit.checks.filter((check) => !check.passed);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="text-base">ATS readability</CardTitle>
            <CardDescription>
              {failed.length === 0
                ? "Every structural check passes."
                : `${failed.length} of ${audit.checks.length} checks need attention.`}
            </CardDescription>
          </div>
          <div className="text-right">
            <div
              className={`font-display text-3xl font-bold tabular-nums ${scoreTone(audit.score)}`}
            >
              {audit.score}
            </div>
            <div className="text-xs text-muted-foreground">of 100</div>
          </div>
        </div>
        <Progress
          value={audit.score}
          className="mt-2 h-1.5"
          aria-label={`ATS readability: ${audit.score} of 100`}
        />
      </CardHeader>

      <CardContent className="space-y-3">
        {/* Failures first: the fix list is what the user came for. */}
        {[...failed, ...audit.checks.filter((check) => check.passed)].map((check) => (
          <div key={check.id} className="flex items-start gap-2.5 text-sm">
            {check.passed ? (
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            ) : check.severity === "HIGH" ? (
              <X className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            )}
            <div className="min-w-0">
              <p className={check.passed ? "" : "font-medium"}>{check.label}</p>
              <p className="text-muted-foreground">{check.detail}</p>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function KeywordPanel({ keywords }: { keywords: KeywordGapReport }) {
  const sourceLabel =
    keywords.source === "job"
      ? "the posting you are targeting"
      : keywords.source === "matches"
        ? `${keywords.sampleSize} postings you are matched against`
        : `${keywords.sampleSize} recent postings`;

  if (keywords.sampleSize === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Keywords</CardTitle>
          <CardDescription>There are no postings to compare your resume with yet.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Keywords</CardTitle>
        <CardDescription>
          {/* Counted, not guessed — so "add Terraform" is an argument, not an
              opinion. */}
          Counted across {sourceLabel}.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {keywords.gaps.length > 0 ? (
          <div>
            <p className="mb-2 text-sm font-medium">Asked for, and missing</p>
            <div className="flex flex-wrap gap-1.5">
              {keywords.gaps.map((gap) => (
                <Badge key={gap.keyword} variant="outline" className="font-normal">
                  {gap.keyword}
                  <span className="ml-1.5 text-muted-foreground tabular-nums">{gap.postings}</span>
                </Badge>
              ))}
            </div>
            <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-3 w-3 shrink-0" />
              The number is how many of those postings ask for it. Only add what you have actually
              done.
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No notable gaps against {sourceLabel}.</p>
        )}

        {keywords.covered.length > 0 ? (
          <div>
            <p className="mb-2 text-sm font-medium">Already covered</p>
            <div className="flex flex-wrap gap-1.5">
              {keywords.covered.map((keyword) => (
                <Badge key={keyword} variant="secondary" className="font-normal">
                  {keyword}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
