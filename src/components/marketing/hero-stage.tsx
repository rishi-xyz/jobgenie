"use client";

import { type ReactNode, useState } from "react";

import type { HeroJob, HeroPerson } from "@/components/marketing/examples";
import { LampShape } from "@/components/marketing/lamp";
import { MatchWindow } from "@/components/marketing/match-window";

/**
 * The lamp, the smoke that runs from it behind the window, and the jobs in the
 * window. Rubbing the lamp scores the same jobs for the next person.
 */
export function HeroStage({
  jobs,
  people,
  lampSmoke,
  children,
}: {
  jobs: HeroJob[];
  people: HeroPerson[];
  lampSmoke: ReactNode;
  children: ReactNode;
}) {
  const [turn, setTurn] = useState(0);
  // Counted apart from `turn`: only a rub draws the smoke again.
  const [rubs, setRubs] = useState(0);
  const [playing, setPlaying] = useState(true);

  return (
    <div className="relative grid gap-10 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-x-14 xl:gap-x-20">
      <div>{children}</div>

      <div className="window-in relative z-10 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <MatchWindow
          jobs={jobs}
          people={people}
          turn={turn}
          playing={playing}
          onNext={() => setTurn((previous) => previous + 1)}
          onPick={(index) => {
            setTurn(index);
            setPlaying(false);
          }}
          onPlaying={setPlaying}
        />
      </div>

      <button
        type="button"
        onClick={() => {
          setTurn((previous) => previous + 1);
          setRubs((previous) => previous + 1);
          setPlaying(false);
        }}
        className="group flex w-52 flex-col items-start gap-3 self-end rounded-3xl text-left focus-visible:ring-4 focus-visible:ring-field-foreground focus-visible:outline-none sm:w-60"
      >
        <svg viewBox="0 0 300 196" className="block w-full overflow-visible" aria-hidden="true">
          <g key={rubs}>{lampSmoke}</g>
          <LampShape className="origin-[160px_180px] transition-transform duration-200 group-hover:-rotate-3 group-active:rotate-3" />
        </svg>
        <span className="relative z-20 rounded-full bg-field-foreground px-4 py-2 text-sm font-medium whitespace-nowrap text-field">
          Rub the lamp for someone else
        </span>
      </button>
    </div>
  );
}
