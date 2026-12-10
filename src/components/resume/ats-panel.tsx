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
 * Everything here is computed in code — the structural checks and the keyword
 * counts — so it renders before any model runs, updates as the user types, and
 * is still there when the daily quota is gone.
 */

export function scoreTone(score: number): string {
  if (score >= 80) return "text-emerald-600 dark:text-emerald-400";
  if (score >= 60) return "text-amber-600 dark:text-amber-400";
  return "text-rose-600 dark:text-rose-400";
}

export function AtsPanel({ audit, compact = false }: { audit: AtsAudit; compact?: boolean }) {
  const failed = audit.checks.filter((check) => !check.passed);

  return (
    <Card>
      <CardHeader className="pb-3">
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
            <div className={`text-3xl font-semibold tabular-nums ${scoreTone(audit.score)}`}>
              {audit.score}
            </div>
            <div className="text-muted-foreground text-xs">of 100</div>
          </div>
        </div>
        <Progress value={audit.score} className="mt-2 h-1.5" />
      </CardHeader>

      <CardContent className="space-y-1.5">
        {/* Failures first: the fix list is what the user came for. */}
        {[...failed, ...(compact ? [] : audit.checks.filter((check) => check.passed))].map(
          (check) => (
            <div key={check.id} className="flex items-start gap-2.5 text-sm">
              {check.passed ? (
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : check.severity === "HIGH" ? (
                <X className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              )}
              <div className="min-w-0">
                <span className={check.passed ? "text-muted-foreground" : "font-medium"}>
                  {check.label}
                </span>
                <span className="text-muted-foreground"> — {check.detail}</span>
              </div>
            </div>
          ),
        )}

        {compact && failed.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            All {audit.checks.length} checks pass. {audit.wordCount} words.
          </p>
        ) : null}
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

  return (
    <Card>
      <CardHeader className="pb-3">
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
                  <span className="text-muted-foreground ml-1.5 tabular-nums">
                    {gap.postings}
                  </span>
                </Badge>
              ))}
            </div>
            <p className="text-muted-foreground mt-2 flex items-start gap-1.5 text-xs">
              <Info className="mt-0.5 h-3 w-3 shrink-0" />
              The number is how many of those postings ask for it. Only add what you have
              actually done.
            </p>
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">
            No notable gaps against {sourceLabel}.
          </p>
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
