"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { LogoMark } from "@/components/globals/logo";
import { REASON_COLORS } from "@/components/jobs/match-score";
import type { HeroJob, HeroPerson } from "@/components/marketing/examples";
import { cn } from "@/lib/utils";
import type { MatchReason, MatchReasonKind } from "@/server/jobs/match";

const KINDS = Object.keys(REASON_COLORS) as MatchReasonKind[];

/**
 * The app's job list, live: the same postings scored for whoever is chosen, so
 * the list re-sorts itself. It moves on by itself until someone takes over.
 */
export function MatchWindow({
  jobs,
  people,
  turn,
  playing,
  onPick,
  onNext,
  onPlaying,
}: {
  jobs: HeroJob[];
  people: HeroPerson[];
  turn: number;
  playing: boolean;
  onPick: (index: number) => void;
  onNext: () => void;
  onPlaying: (playing: boolean) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(true);
  const chosen = turn % people.length;
  const person = people[chosen];
  const best = person.matches.findIndex((match) => match.rank === 0);
  const why = person.matches[best].reasons.find((reason) => reason.kind === "SKILLS");

  // No point in shuffling jobs nobody is looking at.
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return (
    <figure
      ref={ref}
      className="group/window @container overflow-hidden rounded-[1.75rem] border-2 border-b-8 border-frame bg-card text-card-foreground"
    >
      <div className="flex items-center justify-between gap-3 border-b px-4 py-2.5 @xl:px-6">
        <p className="flex items-center gap-2.5 font-display text-xl font-bold tracking-tight">
          <LogoMark className="size-7" />
          Jobs
        </p>
        <button
          type="button"
          onClick={() => onPlaying(!playing)}
          className="flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none motion-reduce:hidden pointer-coarse:h-11"
        >
          {playing ? (
            <Pause className="size-4" aria-hidden="true" />
          ) : (
            <Play className="size-4" aria-hidden="true" />
          )}
          {playing ? "Pause" : "Play"}
        </button>
      </div>

      <div className="flex flex-col gap-2 px-4 pt-4 @xl:flex-row @xl:items-center @xl:gap-4 @xl:px-6">
        <p id="hero-person" className="shrink-0 text-sm text-muted-foreground">
          Scored for a
        </p>
        <div
          role="group"
          aria-labelledby="hero-person"
          className="grid flex-1 grid-cols-3 gap-1 rounded-2xl bg-muted p-1"
        >
          {people.map(({ label }, index) => (
            <button
              key={label}
              type="button"
              aria-pressed={index === chosen}
              onClick={() => onPick(index)}
              className={cn(
                "relative overflow-hidden rounded-xl px-1.5 py-2 text-xs font-semibold transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none @xl:text-sm pointer-coarse:min-h-11",
                index === chosen
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
              {index === chosen && playing ? (
                <span
                  key={turn}
                  aria-hidden="true"
                  onAnimationEnd={onNext}
                  className="turn absolute inset-x-0 bottom-0 h-[3px] bg-blush group-focus-within/window:[animation-play-state:paused] group-hover/window:[animation-play-state:paused] motion-reduce:hidden"
                  style={visible ? undefined : { animationPlayState: "paused" }}
                />
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {/* Placed by rank with a transform, so a new order slides into place. */}
      <ul className="relative mx-2 mt-3 h-[calc(5*var(--row))] [--row:4.5rem] @xl:mx-3">
        {jobs.map((job, index) => {
          const match = person.matches[index];
          return (
            <li
              key={job.id}
              className={cn(
                "absolute inset-x-0 top-0 flex h-(--row) items-center gap-3 rounded-2xl px-2 transition-[transform,background-color] duration-700 ease-[cubic-bezier(0.3,1.15,0.4,1)] @xl:gap-5 @xl:px-3",
                match.rank === 0 ? "z-10 bg-tint-sun" : "bg-card",
              )}
              style={{
                transform: `translateY(${match.rank * 100}%)`,
                transitionDelay: `${match.rank * 50}ms`,
              }}
            >
              <span className="w-11 shrink-0 text-center font-display text-3xl leading-none font-extrabold tabular-nums @xl:w-14 @xl:text-4xl">
                <span className="sr-only">{Math.round(match.score)} of 100: </span>
                <span
                  aria-hidden="true"
                  className="count"
                  style={{ "--count": Math.round(match.score) } as React.CSSProperties}
                />
              </span>
              <span className="min-w-0 flex-1 @xl:flex-none @xl:basis-[13.5rem]">
                <span className="block truncate font-semibold">{job.title}</span>
                <span className="block truncate text-sm text-muted-foreground @max-xl:hidden">
                  {job.company}
                </span>
                <SlidingTally reasons={match.reasons} className="mt-1.5 h-2.5 @xl:hidden" />
              </span>
              <SlidingTally reasons={match.reasons} className="h-4 flex-1 @max-xl:hidden" />
            </li>
          );
        })}
      </ul>

      <figcaption className="mt-2 border-t px-4 py-3 text-sm @xl:px-6">
        <span aria-live={playing ? "off" : "polite"}>
          <span className="font-semibold">{jobs[best].title}</span> comes first.{" "}
          <span className="text-muted-foreground">{why?.detail}.</span>
        </span>
      </figcaption>
    </figure>
  );
}

/** A score's parts, end to end. Moved with transforms so they can slide. */
function SlidingTally({ reasons, className }: { reasons: MatchReason[]; className?: string }) {
  const points = KINDS.map((kind) =>
    Math.max(0, reasons.find((reason) => reason.kind === kind)?.weight ?? 0),
  );
  const starts = points.map((_, index) =>
    points.slice(0, index).reduce((sum, value) => sum + value, 0),
  );

  return (
    <span
      aria-hidden="true"
      className={cn("relative block overflow-hidden rounded-full bg-muted", className)}
    >
      {KINDS.map((kind, index) => (
        <span
          key={kind}
          className={cn(
            "absolute inset-0 origin-left transition-transform duration-700 ease-out",
            REASON_COLORS[kind],
          )}
          style={{ transform: `translateX(${starts[index]}%) scaleX(${points[index] / 100})` }}
        />
      ))}
    </span>
  );
}
