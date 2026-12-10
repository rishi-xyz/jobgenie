import { cn } from "@/lib/utils";
import type { MatchReason } from "@/server/jobs/match";

/**
 * The match score, and why.
 *
 * Shown as a number with its reasons rather than as a bare percentage: a score
 * nobody can interrogate is one users correctly refuse to trust, and the
 * reasons are already persisted for exactly this.
 *
 * A null score is rendered as "not scored yet" instead of 0%. A posting
 * ingested since the last `matches:compute` genuinely has no score, and 0%
 * would read as "we checked, and you are a terrible fit".
 */

export function scoreTone(score: number): string {
  if (score >= 70) return "text-emerald-600 dark:text-emerald-400";
  if (score >= 45) return "text-amber-600 dark:text-amber-400";
  return "text-muted-foreground";
}

export function MatchScore({ score, className }: { score: number | null; className?: string }) {
  if (score === null) {
    return (
      <span className={cn("text-xs text-muted-foreground", className)} title="Not scored yet">
        Not scored yet
      </span>
    );
  }

  return (
    <span className={cn("flex items-baseline gap-1", className)}>
      <span className={cn("text-2xl font-semibold tabular-nums", scoreTone(score))}>
        {Math.round(score)}
      </span>
      <span className="text-xs text-muted-foreground">/ 100 match</span>
    </span>
  );
}

export function MatchReasons({
  reasons,
  limit,
  className,
}: {
  reasons: MatchReason[];
  limit?: number;
  className?: string;
}) {
  if (reasons.length === 0) return null;
  const shown = limit ? reasons.slice(0, limit) : reasons;

  return (
    <ul className={cn("space-y-1 text-sm text-muted-foreground", className)}>
      {shown.map((reason) => (
        <li key={reason.kind} className="flex items-start gap-2">
          <span
            aria-hidden="true"
            className="mt-[0.45rem] h-1.5 w-1.5 shrink-0 rounded-full bg-brand"
          />
          <span>
            {reason.detail}
            {/* The points are the score: showing them is what makes the total
                checkable rather than asserted. */}
            <span className="ml-1 text-xs tabular-nums opacity-60">
              +{reason.weight.toFixed(reason.weight < 10 ? 1 : 0)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
