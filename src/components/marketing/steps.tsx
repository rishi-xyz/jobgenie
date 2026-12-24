import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";

import { scoreBackendJob } from "@/components/marketing/examples";
import { ScoreRing } from "@/components/marketing/score-ring";
import { type RibbonPoint, SmokeRibbon } from "@/components/marketing/smoke";

/** One wave across the page, passing behind each step's picture. */
const WAVE: RibbonPoint[] = [
  { x: -200, y: 120, width: 50 },
  { x: -60, y: 104, width: 52 },
  { x: 70, y: 74, width: 54 },
  { x: 275, y: 42, width: 57 },
  { x: 479, y: 74, width: 60 },
  { x: 684, y: 106, width: 63 },
  { x: 888, y: 74, width: 66 },
  { x: 1090, y: 38, width: 70 },
  { x: 1240, y: 60, width: 74 },
  { x: 1420, y: 130, width: 80 },
];

const TILE =
  "grid size-36 place-items-center rounded-[2rem] border-2 border-b-8 border-frame bg-card";

export function MarketingSteps() {
  const { score, reasons } = scoreBackendJob();

  return (
    <section id="how" className="overflow-clip bg-background">
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 md:py-28">
        <h2 className="rise max-w-3xl font-display text-4xl leading-[1.02] font-extrabold tracking-[-0.025em] sm:text-5xl md:text-6xl">
          From one short form to a job worth applying for
        </h2>

        <div className="smoke-scroll relative mt-12 md:mt-16">
          <svg
            viewBox="0 0 1200 160"
            className="absolute inset-x-0 top-0 hidden w-full overflow-visible md:block"
            aria-hidden="true"
          >
            <SmokeRibbon id="steps-smoke" points={WAVE} edge="var(--background)" />
          </svg>

          <ol className="relative grid gap-12 md:grid-cols-3 md:gap-8">
            <Step
              number={1}
              title="Describe yourself once"
              text="Your field, your years of experience and your skills. Change them whenever you like."
              picture={
                <span className="flex flex-col items-start gap-1.5" aria-hidden="true">
                  {["bg-tint-blush", "bg-tint-sun", "bg-tint-jade"].map((color, index) => (
                    <span
                      key={color}
                      className={`${color} rounded-full px-3 py-1 text-sm font-semibold`}
                      style={{ marginLeft: `${index * 0.6}rem` }}
                    >
                      {["Go", "Postgres", "7 years"][index]}
                    </span>
                  ))}
                </span>
              }
            />
            <Step
              number={2}
              title="Read the scores"
              text="Each posting gets a score out of 100, with the reason for every point and the skills you are missing."
              picture={
                <span aria-hidden="true">
                  <ScoreRing score={score} reasons={reasons} className="size-24" />
                </span>
              }
            />
            <Step
              number={3}
              title="Prepare, then apply"
              text="Test your resume, rehearse the interview, and apply on the original listing. The tracker remembers the rest."
              picture={
                <span
                  className="grid size-20 place-items-center rounded-full bg-primary text-primary-foreground"
                  aria-hidden="true"
                >
                  <ArrowUpRight className="size-11" strokeWidth={2.5} />
                </span>
              }
            />
          </ol>
        </div>
      </div>
    </section>
  );
}

function Step({
  number,
  title,
  text,
  picture,
}: {
  number: number;
  title: string;
  text: string;
  picture: ReactNode;
}) {
  return (
    <li>
      <div className={TILE}>{picture}</div>
      <div className="rise">
        <h3 className="mt-6 flex items-baseline gap-2.5 font-display text-2xl font-bold tracking-tight sm:text-3xl">
          <span aria-hidden="true" className="text-primary">
            {number}
          </span>
          {title}
        </h3>
        <p className="mt-2 max-w-[24rem] leading-relaxed text-muted-foreground">{text}</p>
      </div>
    </li>
  );
}
