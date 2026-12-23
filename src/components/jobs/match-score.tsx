import type * as React from "react";

import { cn } from "@/lib/utils";
import type { MatchReason, MatchReasonKind } from "@/server/jobs/match";

/**
 * Each part of the score has its own colour, the same wherever a score is
 * drawn. The points are always in text beside it, so colour is never the only
 * way to tell the parts apart.
 */
export const REASON_COLORS: Record<MatchReasonKind, string> = {
  SEMANTIC: "bg-mulberry",
  SKILLS: "bg-raspberry",
  ROLE: "bg-blush",
  SENIORITY: "bg-tangerine",
  LOCATION: "bg-jade",
  SALARY: "bg-cobalt",
};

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

export function MatchScore({
  score,
  reasons = [],
  className,
}: {
  score: number | null;
  /** With reasons, the score is drawn as the points that make it up. */
  reasons?: MatchReason[];
  className?: string;
}) {
  if (score === null) {
    return <span className={cn("text-sm text-muted-foreground", className)}>Not scored yet</span>;
  }

  return (
    <div className={cn("space-y-1.5", className)}>
      <p className="flex items-baseline gap-1.5">
        <span className="font-display text-3xl leading-none font-bold tabular-nums">
          {Math.round(score)}
        </span>
        <span className="text-sm text-muted-foreground">of 100</span>
      </p>
      {reasons.length > 0 ? <ScoreTally reasons={reasons} /> : null}
    </div>
  );
}

/**
 * The score as the sum it is: one segment per reason, as long as the points
 * that reason earned, on a track of 100.
 *
 * Hidden from assistive technology because the reasons, with the same points,
 * are listed as text beside it.
 */
export function ScoreTally({
  reasons,
  active = null,
  animate = false,
  className,
}: {
  reasons: MatchReason[];
  active?: MatchReason["kind"] | null;
  animate?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn("flex h-2 w-full gap-0.5 overflow-hidden rounded-sm bg-muted", className)}
    >
      {reasons
        .filter((reason) => reason.weight > 0)
        .map((reason, index) => (
          <span
            key={reason.kind}
            title={`${reason.detail}: ${formatPoints(reason.weight)}`}
            className={cn(
              "h-full rounded-[2px] transition-opacity",
              REASON_COLORS[reason.kind],
              animate && "tally-in",
              active !== null && active !== reason.kind && "opacity-30",
            )}
            style={{ width: `${reason.weight}%`, "--i": index } as React.CSSProperties}
          />
        ))}
    </div>
  );
}

export function formatPoints(weight: number): string {
  return `+${weight.toFixed(weight < 10 && weight % 1 !== 0 ? 1 : 0)}`;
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
    <ul className={cn("space-y-1.5 text-sm", className)}>
      {shown.map((reason) => (
        <li key={reason.kind} className="flex items-baseline gap-2.5">
          {/* The points are the score: showing them is what makes the total
              checkable rather than asserted. */}
          <span
            className={cn(
              "w-9 shrink-0 text-right font-medium tabular-nums",
              reason.weight > 0 ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {formatPoints(reason.weight)}
          </span>
          <span
            aria-hidden="true"
            className={cn(
              "size-2 shrink-0 -translate-y-px rounded-full",
              reason.weight > 0 ? REASON_COLORS[reason.kind] : "border border-input",
            )}
          />
          <span className="text-muted-foreground">{reason.detail}</span>
        </li>
      ))}
    </ul>
  );
}
