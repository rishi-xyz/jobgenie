"use client";

import { Check } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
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
      <CardHeader>
        <CardTitle className="text-base">Skill demand</CardTitle>
        <CardDescription>
          Across {radar.sampleSize} postings you are matched against
          {radar.averageScore !== null ? `, averaging ${radar.averageScore}% match` : ""}.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-2.5">
        {rows.map((row) => (
          <div key={row.skill} className="flex items-center gap-3 text-sm">
            <div className="w-28 shrink-0 truncate sm:w-36" title={row.skill}>
              <span className={row.covered ? "text-muted-foreground" : "font-medium"}>
                {row.skill}
              </span>
              {row.covered ? (
                <Check
                  className="ml-1 inline size-3.5 text-success"
                  role="img"
                  aria-label="on your profile"
                />
              ) : null}
            </div>

            <div className="h-2 flex-1 overflow-hidden rounded-sm bg-muted">
              <div
                className={cn(
                  "h-full rounded-r-sm",
                  row.covered ? "bg-muted-foreground/40" : "bg-primary",
                )}
                style={{ width: `${(row.postings / max) * 100}%` }}
              />
            </div>

            <div className="w-20 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {row.postings} {row.postings === 1 ? "role" : "roles"}
            </div>
          </div>
        ))}

        <p className="pt-1 text-xs text-muted-foreground">
          Bright bars are gaps. Grey bars with a tick are already on your profile. If you have a
          skill that shows as a gap, add it in Settings.
        </p>
      </CardContent>
    </Card>
  );
}
