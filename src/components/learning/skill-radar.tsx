"use client";

import { Check } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { GapRadar } from "@/server/learning/gaps";

/**
 * Demand against coverage, as bars.
 *
 * Not a radar chart, despite the name in the plan: a radar chart with twenty
 * spokes is unreadable, and the thing a user wants to know is an ordering —
 * what is asked for most that I do not have. A sorted bar list answers that
 * directly, and the number of postings is printed rather than only encoded in
 * a length.
 */
export function SkillRadar({ radar }: { radar: GapRadar }) {
  if (radar.empty) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Skill demand</CardTitle>
          <CardDescription>
            Nothing to measure yet: this is counted from the postings you are matched against, and
            there are none.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const rows = radar.demand.slice(0, 14);
  const max = Math.max(...rows.map((row) => row.postings), 1);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Skill demand</CardTitle>
        <CardDescription>
          Across {radar.sampleSize} postings you are matched against
          {radar.averageScore !== null ? `, averaging ${radar.averageScore}% match` : ""}.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-2">
        {rows.map((row) => (
          <div key={row.skill} className="flex items-center gap-3 text-sm">
            <div className="w-36 shrink-0 truncate" title={row.skill}>
              {row.covered ? (
                <Check className="mr-1 inline h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : null}
              <span className={row.covered ? "" : "font-medium"}>{row.skill}</span>
            </div>

            <div className="bg-muted h-2 flex-1 overflow-hidden rounded">
              <div
                className={`h-full rounded ${
                  row.covered ? "bg-emerald-500/60" : "bg-amber-500/80"
                }`}
                style={{ width: `${(row.postings / max) * 100}%` }}
              />
            </div>

            <div className="text-muted-foreground w-20 shrink-0 text-right text-xs tabular-nums">
              {row.postings} {row.postings === 1 ? "role" : "roles"}
            </div>
          </div>
        ))}

        <p className="text-muted-foreground pt-1 text-xs">
          Green is covered by your resume or profile; amber is a gap. Coverage is matched against
          your words, so a skill you have but never wrote down counts as a gap — because to a
          recruiter it is one.
        </p>
      </CardContent>
    </Card>
  );
}
