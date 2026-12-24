"use client";

import { useState } from "react";

import { formatPoints, REASON_COLORS, ScoreTally } from "@/components/jobs/match-score";
import { cn } from "@/lib/utils";
import type { MatchReason, MatchReasonKind } from "@/server/jobs/match";

export type PostingPart = { text: string; kind?: MatchReasonKind };

/**
 * The posting beside its score. Pointing at a reason, or tabbing to it, keeps
 * its phrase highlighted and lets the others fade, which is the whole idea of
 * the product in one gesture.
 */
export function MatchDemo({
  title,
  company,
  body,
  rest,
  score,
  reasons,
  missingSkills,
  stacked,
}: {
  title: PostingPart[];
  company: string;
  body: PostingPart[];
  rest: string;
  score: number;
  reasons: MatchReason[];
  missingSkills: string[];
  stacked: boolean;
}) {
  const [active, setActive] = useState<MatchReasonKind | null>(null);

  // Highlights appear in the order the bar fills.
  const order = new Map(reasons.map((reason, index) => [reason.kind, index]));

  const mark = (part: PostingPart, index: number) =>
    part.kind ? (
      <mark
        key={index}
        className={cn(
          "marker-in marker transition-colors",
          active !== null && active !== part.kind && "bg-transparent text-inherit",
        )}
        style={{ "--i": order.get(part.kind) ?? 0 } as React.CSSProperties}
      >
        {part.text}
      </mark>
    ) : (
      <span key={index}>{part.text}</span>
    );

  return (
    <figure className="overflow-hidden rounded-[2rem] border-2 border-b-8 border-frame bg-card text-left text-card-foreground">
      <div className={cn("grid", !stacked && "md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]")}>
        <div className={cn("space-y-4 p-6", !stacked && "md:p-9")}>
          <div>
            <p
              className={cn(
                "font-display text-2xl leading-snug font-bold",
                !stacked && "md:text-4xl",
              )}
            >
              {title.map(mark)}
            </p>
            <p className="mt-1 text-muted-foreground">{company}</p>
          </div>
          <p className={cn("leading-loose", !stacked && "md:text-xl md:leading-loose")}>
            {body.map(mark)}
          </p>
          <p
            className={cn(
              "leading-loose text-muted-foreground",
              stacked ? "hidden" : "max-md:hidden md:text-xl md:leading-loose",
            )}
          >
            {rest}
          </p>
        </div>

        <div
          className={cn("space-y-4 border-t p-6", !stacked && "md:border-t-0 md:border-l md:p-9")}
        >
          <p className="flex items-baseline gap-2">
            <span className="font-display text-8xl leading-none font-extrabold tracking-tight tabular-nums">
              <span className="sr-only">{Math.round(score)}</span>
              <span
                aria-hidden="true"
                className="count-in count"
                style={{ "--count": Math.round(score) } as React.CSSProperties}
              />
            </span>
            <span className="text-muted-foreground">of 100</span>
          </p>
          <ScoreTally reasons={reasons} active={active} animate className="h-7 rounded-lg" />

          <ul className="-mx-2" onMouseLeave={() => setActive(null)}>
            {reasons.map((reason) => (
              <li key={reason.kind}>
                <button
                  type="button"
                  aria-pressed={active === reason.kind}
                  onMouseEnter={() => setActive(reason.kind)}
                  onFocus={() => setActive(reason.kind)}
                  onBlur={() => setActive(null)}
                  onClick={() => setActive(reason.kind)}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-lg px-2 py-1.5 text-left text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                    active === reason.kind && "bg-accent",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn("mt-1 size-3 shrink-0 rounded-full", REASON_COLORS[reason.kind])}
                  />
                  <span className="w-9 shrink-0 text-right font-semibold tabular-nums">
                    {formatPoints(reason.weight)}
                  </span>
                  <span>{reason.detail}</span>
                </button>
              </li>
            ))}
          </ul>

          {missingSkills.length > 0 ? (
            <p className="border-t pt-4 text-sm text-muted-foreground">
              Asked for, and not on your profile:{" "}
              <span className="font-medium text-foreground">{missingSkills.join(", ")}</span>
            </p>
          ) : null}
        </div>
      </div>
      <figcaption className="bg-muted px-6 py-3 text-sm text-muted-foreground">
        A made-up posting and candidate, scored by the same code that scores yours.
      </figcaption>
    </figure>
  );
}
