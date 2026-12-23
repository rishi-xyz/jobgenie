"use client";

import { type ReactNode, useState } from "react";

import { REASON_COLORS } from "@/components/jobs/match-score";
import type { HeroExample } from "@/components/marketing/examples";
import { LampShape } from "@/components/marketing/lamp";
import { ScoreRing } from "@/components/marketing/score-ring";
import { cn } from "@/lib/utils";

/**
 * Where a card sits: in front, then the two waiting behind it. Sizes here follow
 * the scene's own width, not the window's: it is narrower in two columns on a
 * laptop than in one on a tablet.
 */
const SLOTS = [
  "z-30 -rotate-3",
  "z-20 translate-x-[80%] -translate-y-[104%] rotate-6 scale-90",
  "z-10 translate-x-[88%] translate-y-[172%] rotate-3 scale-[0.8] @xl:translate-x-[112%] @xl:translate-y-[150%] @xl:scale-90",
];

/**
 * The lamp, its smoke, and the jobs that come out of it. Rubbing the lamp
 * brings the next job to the front and draws the smoke again.
 */
export function HeroScene({ examples, smoke }: { examples: HeroExample[]; smoke: ReactNode }) {
  const [turn, setTurn] = useState(0);
  const front = examples[turn % examples.length];

  return (
    <div className="@container relative mx-auto aspect-[640/660] w-full max-w-[40rem]">
      <svg
        viewBox="0 0 640 660"
        className="absolute inset-0 size-full overflow-visible"
        aria-hidden="true"
      >
        {/* The key restarts the drawing-in animation. */}
        <g key={turn}>{smoke}</g>
      </svg>

      <ul className="absolute top-[27%] left-0 w-[54%] @xl:w-[17.5rem]">
        {examples.map((example, index) => {
          const slot = (index - (turn % examples.length) + examples.length) % examples.length;
          return (
            <li
              key={example.id}
              aria-hidden={slot !== 0}
              className={cn(
                "hero-card absolute inset-x-0 top-0 transition-[translate,rotate,scale] duration-500 ease-out",
                SLOTS[slot],
              )}
              style={{ "--i": slot } as React.CSSProperties}
            >
              <JobCard example={example} open={slot === 0} />
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        onClick={() => setTurn((previous) => previous + 1)}
        className="group absolute bottom-0 left-[3%] w-[48%] rounded-3xl text-left focus-visible:ring-4 focus-visible:ring-field-foreground focus-visible:outline-none"
      >
        <svg viewBox="0 0 300 196" className="block w-full overflow-visible" aria-hidden="true">
          <LampShape className="origin-[160px_180px] transition-transform duration-200 group-hover:-rotate-3 group-active:rotate-3" />
        </svg>
        <span className="absolute top-full left-0 mt-2 rounded-full bg-field-foreground px-4 py-2 text-sm font-medium whitespace-nowrap text-field @xl:left-1/2 @xl:-translate-x-1/2">
          Rub the lamp for another job
        </span>
      </button>

      <p className="sr-only" aria-live="polite">
        {turn > 0
          ? `${front.title} at ${front.company} scores ${Math.round(front.score)} of 100.`
          : ""}
      </p>
    </div>
  );
}

/** Only the card in front lists its reasons, so the smoke shows between the rest. */
function JobCard({ example, open }: { example: HeroExample; open: boolean }) {
  const best = [...example.reasons].filter((reason) => reason.weight > 0).slice(0, 3);

  return (
    <div className="rounded-2xl bg-card p-4 text-card-foreground shadow-[0_18px_40px_-18px_oklch(0.24_0.1_328/0.55)] @xl:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-lg leading-tight font-bold @xl:text-xl">
            {example.title}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">{example.company}</p>
        </div>
        <ScoreRing
          score={example.score}
          reasons={example.reasons}
          className="-mt-8 -mr-8 rounded-full bg-card p-1 @max-xl:size-16"
        />
      </div>
      <ul className={cn("mt-4 space-y-2 text-sm @max-xl:hidden", !open && "hidden")}>
        {best.map((reason) => (
          <li key={reason.kind} className="flex items-start gap-2 leading-snug">
            <span
              aria-hidden="true"
              className={cn("mt-1 size-2.5 shrink-0 rounded-full", REASON_COLORS[reason.kind])}
            />
            {reason.detail}
          </li>
        ))}
      </ul>
    </div>
  );
}
