"use client";

import { useOptimistic, useTransition } from "react";
import { Clock, ExternalLink, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { buildLearningPlan, toggleLearningItem } from "@/actions/learning";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { unwrapAiResult } from "@/lib/ai-result";
import type { GapRadar } from "@/server/learning/gaps";
import type { ActivePlan, planProgress } from "@/server/learning/plan";

/** Minutes as something a person would say. */
function readingTime(minutes: number | null): string | null {
  if (!minutes) return null;
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

export function LearningPlanCard({
  plan,
  progress,
  radar,
}: {
  plan: ActivePlan | null;
  progress: ReturnType<typeof planProgress> | null;
  radar: GapRadar;
}) {
  /**
   * Why there is nothing to build, when there is nothing to build. Known from
   * the radar the page already has, so the user reads it before pressing a
   * button rather than getting it back as a toast.
   */
  const blocked = radar.empty
    ? "Match some jobs first. A plan built on no postings would be a guess."
    : radar.gaps.length === 0
      ? "Your profile already covers everything your matched postings ask for."
      : null;
  const [pending, startTransition] = useTransition();

  /**
   * Ticking an item is a database write behind a server action, and waiting
   * for the round trip to re-render a checkbox feels broken. `useOptimistic`
   * shows the tick immediately and React rolls it back if the write fails.
   */
  const [done, setDone] = useOptimistic(
    new Set(plan?.items.filter((item) => item.completedAt).map((item) => item.id) ?? []),
    (current: Set<string>, change: { id: string; done: boolean }) => {
      const next = new Set(current);
      if (change.done) next.add(change.id);
      else next.delete(change.id);
      return next;
    },
  );

  function build() {
    startTransition(async () => {
      const result = await buildLearningPlan();
      // A plan without a rationale is still a plan, so success is reported
      // even when the model leg failed.
      if (unwrapAiResult(result, { fallback: "Could not build a plan" })) {
        toast.success("Plan built");
      }
    });
  }

  if (!plan) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">No plan yet</CardTitle>
          <CardDescription>
            A plan is assembled from the gaps above: real articles for the skills your matched
            postings ask for and your profile does not mention.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={build} disabled={pending || blocked !== null}>
            {pending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            Build a plan
          </Button>
          {blocked ? <p className="mt-2 text-sm text-muted-foreground">{blocked}</p> : null}
        </CardContent>
      </Card>
    );
  }

  // Grouped by the gap each item was chosen for, which is the plan's argument.
  const bySkill = new Map<string, ActivePlan["items"]>();
  for (const item of plan.items) {
    const key = item.targetSkill ?? "Other";
    bySkill.set(key, [...(bySkill.get(key) ?? []), item]);
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">{plan.title}</CardTitle>
            {progress ? (
              <CardDescription>
                {progress.done} of {progress.total} done
                {progress.minutesLeft > 0
                  ? `, about ${readingTime(progress.minutesLeft)} left`
                  : ""}
              </CardDescription>
            ) : null}
          </div>
          <Button variant="outline" size="sm" onClick={build} disabled={pending}>
            {pending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Rebuild
          </Button>
        </div>
        {progress ? (
          <Progress
            value={progress.percent}
            className="mt-2 h-1.5"
            aria-label={`${progress.done} of ${progress.total} done`}
          />
        ) : null}
      </CardHeader>

      <CardContent className="space-y-5">
        {plan.rationale ? (
          <p className="text-sm leading-relaxed text-muted-foreground">{plan.rationale}</p>
        ) : null}

        {[...bySkill.entries()].map(([skill, items]) => (
          <div key={skill}>
            <h3 className="mb-2 text-sm font-medium">{skill}</h3>
            <div className="space-y-2">
              {items.map((entry) => {
                const checked = done.has(entry.id);
                const time = readingTime(entry.item.estimatedMinutes);

                return (
                  <div
                    key={entry.id}
                    className="flex items-start gap-3 rounded-lg border p-3 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`Mark “${entry.item.title}” ${checked ? "not done" : "done"}`}
                      className="mt-1 h-4 w-4 shrink-0 cursor-pointer"
                      onChange={(event) => {
                        const next = event.target.checked;
                        startTransition(async () => {
                          setDone({ id: entry.id, done: next });
                          try {
                            await toggleLearningItem(entry.id, next);
                          } catch (error) {
                            toast.error(
                              error instanceof Error ? error.message : "Could not save that",
                            );
                          }
                        });
                      }}
                    />

                    <div className="min-w-0 flex-1">
                      <a
                        href={entry.item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`font-medium hover:underline ${
                          checked ? "text-muted-foreground line-through" : ""
                        }`}
                      >
                        {entry.item.title}
                        <ExternalLink className="ml-1 inline h-3 w-3" />
                      </a>

                      {entry.item.summary ? (
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                          {entry.item.summary}
                        </p>
                      ) : null}

                      <div className="mt-1.5 flex items-center gap-2">
                        <Badge variant="secondary" className="font-normal">
                          {entry.item.provider ?? entry.item.type.toLowerCase()}
                        </Badge>
                        {time ? (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <Clock className="h-3 w-3" />
                            {/* The publisher's own estimate, not ours. */}
                            {time}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
