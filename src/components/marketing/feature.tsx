import { Mic, Volume2 } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * What happens after a job is found, each part shown as a picture of the thing
 * itself. The example text in the pictures is invented, and the page says so.
 */
export function MarketingFeatures() {
  return (
    <section id="what-it-does" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 md:py-28">
      <h2 className="max-w-3xl font-display text-4xl leading-[1.02] font-extrabold tracking-[-0.025em] sm:text-5xl md:text-6xl">
        Then it helps you get the interview
      </h2>

      <ul className="mt-12 grid gap-5 md:mt-16 lg:grid-cols-12">
        <Panel
          className="bg-tint-blush lg:col-span-7"
          title="Get your resume roasted"
          text="Upload a PDF for a blunt opinion that quotes your own lines and says how to fix them, next to the checks hiring software runs. The file is read once and not stored."
        >
          <ResumePicture />
        </Panel>
        <Panel
          className="bg-tint-jade lg:col-span-5"
          title="Defend what you wrote"
          text="Upload your resume and be interviewed about the claims on it. This one runs on your own API key."
        >
          <ResumeInterviewPicture />
        </Panel>
        <Panel
          className="bg-deep text-deep-foreground lg:col-span-5"
          textClassName="text-deep-foreground/85"
          title="Practise the interview"
          text="Answer out loud and the interviewer follows up on what you said. You can type instead at any point."
        >
          <InterviewPicture />
        </Panel>
        <Panel
          className="bg-tint-sun lg:col-span-7"
          title="Track what you have sent"
          text="Drag each application along as things happen, get reminded of the next step, and see which stage they tend to stop at."
        >
          <BoardPicture />
        </Panel>
      </ul>
      <p className="mt-5 text-sm text-muted-foreground">
        The jobs, people and scores in these pictures are made up.
      </p>
    </section>
  );
}

function Panel({
  title,
  text,
  className,
  textClassName,
  children,
}: {
  title: string;
  text: string;
  className?: string;
  textClassName?: string;
  children: ReactNode;
}) {
  return (
    <li
      className={cn(
        "relative flex flex-col justify-between gap-10 overflow-clip rounded-[2rem] px-6 pt-8 sm:px-10 sm:pt-10",
        className,
      )}
    >
      <div>
        <h3 className="font-display text-3xl leading-tight font-bold tracking-tight sm:text-4xl">
          {title}
        </h3>
        <p
          className={cn(
            "mt-3 max-w-[34rem] text-base leading-relaxed text-foreground/85 sm:text-lg",
            textClassName,
          )}
        >
          {text}
        </p>
      </div>
      {children}
    </li>
  );
}

const SHADOW = "shadow-[0_18px_40px_-20px_oklch(0.24_0.1_328/0.5)]";

function ResumePicture() {
  return (
    <div className="relative mx-auto h-72 w-full max-w-xl sm:h-80">
      <div className="absolute inset-x-0 top-8 h-full rotate-[9deg] rounded-2xl bg-raspberry" />
      <div className="absolute inset-x-0 top-8 h-full -rotate-[8deg] rounded-2xl bg-tangerine" />
      <div
        className={cn(
          "absolute inset-x-5 top-3 h-full rounded-2xl bg-card p-6 text-card-foreground sm:p-8",
          SHADOW,
        )}
      >
        <div className="flex items-center gap-4" aria-hidden="true">
          <div className="size-12 rounded-full bg-tint-sun" />
          <div className="space-y-2">
            <div className="h-3 w-36 rounded-full bg-foreground" />
            <div className="h-2 w-24 rounded-full bg-input" />
          </div>
        </div>
        <p className="mt-6 text-sm text-muted-foreground line-through">
          Responsible for improving the checkout service.
        </p>
        <p className="mt-2 text-base leading-relaxed sm:text-lg">
          Cut checkout time <span className="marker">from 1.9 s to 600 ms</span> by moving price
          lookups <span className="marker">into Postgres</span>.
        </p>
        <div className="mt-5 space-y-2.5" aria-hidden="true">
          <div className="h-2 w-full rounded-full bg-muted" />
          <div className="h-2 w-11/12 rounded-full bg-muted" />
          <div className="h-2 w-4/5 rounded-full bg-muted" />
        </div>
      </div>
      <p className="absolute top-0 -right-1 rotate-6 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground sm:right-0">
        Now it has a number
      </p>
    </div>
  );
}

function ResumeInterviewPicture() {
  return (
    <div className="relative mx-auto h-80 w-full max-w-md">
      <div
        className={cn(
          "absolute inset-x-0 top-6 h-full -rotate-3 rounded-2xl bg-card p-6 text-card-foreground sm:p-7",
          SHADOW,
        )}
      >
        <div className="space-y-2.5" aria-hidden="true">
          <div className="h-3 w-32 rounded-full bg-foreground" />
          <div className="h-2 w-full rounded-full bg-muted" />
          <div className="h-2 w-10/12 rounded-full bg-muted" />
        </div>
        <p className="mt-5 text-[0.9375rem] leading-relaxed sm:text-base">
          Cut checkout time <span className="marker">from 1.9 s to 600 ms</span> by moving price
          lookups into Postgres.
        </p>
      </div>
      <p
        className={cn(
          "absolute right-2 bottom-6 left-0 rotate-2 rounded-3xl rounded-tr-md bg-primary p-5 text-base leading-snug font-semibold text-primary-foreground sm:text-lg",
          SHADOW,
        )}
      >
        How did you measure that, and which part of it was your work?
      </p>
    </div>
  );
}

/** Bar heights for a drawing of a voice, not a recording of one. */
const VOICE = [18, 34, 52, 30, 66, 88, 58, 40, 74, 96, 70, 44, 26, 48, 80, 62, 36, 54, 30, 16];
const VOICE_COLORS = ["bg-raspberry", "bg-blush", "bg-tangerine", "bg-jade"];

function InterviewPicture() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 pb-8 sm:pb-10">
      <p className="flex max-w-[92%] items-start gap-2.5 rounded-3xl rounded-bl-md bg-card p-4 leading-snug font-medium text-card-foreground">
        <Volume2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
        You said the queue backed up. How did you find out which consumer was slow?
      </p>
      <div className="flex h-24 items-center gap-1.5" aria-hidden="true">
        <span className="mr-2 grid size-12 shrink-0 place-items-center rounded-full bg-marker text-marker-foreground">
          <Mic className="size-5" />
        </span>
        {VOICE.map((height, index) => (
          <span
            key={index}
            className={cn("flex-1 rounded-full", VOICE_COLORS[Math.floor(index / 5)])}
            style={{ height: `${height}%` }}
          />
        ))}
      </div>
      <div className="flex items-center gap-4 rounded-3xl bg-card p-4 text-card-foreground">
        <span className="grid size-14 shrink-0 place-items-center rounded-full bg-marker font-display text-2xl font-bold text-marker-foreground">
          72
        </span>
        <p className="text-sm leading-snug">
          A stronger answer would say what you changed once you knew.
        </p>
      </div>
    </div>
  );
}

const BOARD = [
  { stage: "Applied", color: "bg-cobalt", cards: ["Platform Engineer", "Data Engineer"] },
  { stage: "Screening", color: "bg-mulberry", cards: ["Go Developer"] },
  { stage: "Interviewing", color: "bg-tangerine", cards: ["Staff Engineer"] },
];

function BoardPicture() {
  return (
    <div className="relative mx-auto grid h-72 w-full max-w-2xl grid-cols-3 gap-2 sm:h-80 sm:gap-4">
      {BOARD.map((column) => (
        <div key={column.stage} className="rounded-t-2xl bg-card/70 p-2 sm:p-3">
          <p className="flex items-center gap-1.5 px-1 py-1 text-xs font-semibold sm:gap-2 sm:text-sm">
            <span
              className={cn("size-2.5 shrink-0 rounded-full max-sm:hidden", column.color)}
              aria-hidden="true"
            />
            {column.stage}
          </p>
          <div className="mt-2 space-y-2">
            {column.cards.map((card) => (
              <div key={card} className="rounded-xl bg-card p-3 text-card-foreground shadow-xs">
                <p className="text-xs leading-snug font-semibold sm:text-sm">{card}</p>
                <div className="mt-3 h-1.5 w-2/3 rounded-full bg-muted" aria-hidden="true" />
              </div>
            ))}
          </div>
        </div>
      ))}

      {/* The one being moved. */}
      <div className="absolute top-[52%] left-[43%] w-[40%] rotate-[-7deg] sm:w-[34%]">
        <div className={cn("rounded-xl bg-primary p-4 text-primary-foreground", SHADOW)}>
          <p className="text-sm leading-snug font-semibold sm:text-base">Backend Engineer</p>
          <p className="mt-1 text-xs sm:text-sm">Call on Thursday</p>
        </div>
        <svg
          viewBox="0 0 24 24"
          className="absolute -right-4 -bottom-7 size-11 rotate-[7deg]"
          aria-hidden="true"
        >
          <path
            d="M5 2.5l14 11.2-6.3.7 3.6 6.6-2.9 1.5-3.5-6.7L5 20z"
            fill="var(--foreground)"
            stroke="var(--card)"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}
