import { cn } from "@/lib/utils";
import type { MatchReason, MatchReasonKind } from "@/server/jobs/match";

const COLOR: Record<MatchReasonKind, string> = {
  SEMANTIC: "var(--mulberry)",
  SKILLS: "var(--raspberry)",
  ROLE: "var(--blush)",
  SENIORITY: "var(--tangerine)",
  LOCATION: "var(--jade)",
  SALARY: "var(--cobalt)",
};

/** A score as the sum it is, wound into a ring. The number is real text. */
export function ScoreRing({
  score,
  reasons,
  className,
}: {
  score: number;
  reasons: MatchReason[];
  className?: string;
}) {
  const earned = reasons.filter((reason) => reason.weight > 0);
  const starts = earned.map((_, index) =>
    earned.slice(0, index).reduce((sum, reason) => sum + reason.weight, 0),
  );

  return (
    <span className={cn("relative grid size-20 shrink-0 place-items-center", className)}>
      <svg viewBox="0 0 80 80" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="40" cy="40" r="33" fill="none" stroke="var(--muted)" strokeWidth="11" />
        {earned.map((reason, index) => (
          <circle
            key={reason.kind}
            cx="40"
            cy="40"
            r="33"
            fill="none"
            stroke={COLOR[reason.kind]}
            strokeWidth="11"
            pathLength={100}
            strokeDasharray={`${Math.max(0.5, reason.weight - 0.9)} 100`}
            strokeDashoffset={-starts[index]}
          />
        ))}
      </svg>
      <span className="font-display text-2xl leading-none font-bold tabular-nums">
        {Math.round(score)}
        <span className="sr-only"> of 100</span>
      </span>
    </span>
  );
}
