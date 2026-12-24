import { Mic, Volume2 } from "lucide-react";
import type { ReactNode } from "react";

import { InView } from "@/components/marketing/in-view";
import { cn } from "@/lib/utils";

const PANELS: { title: string; text: string; className: string; dark?: boolean }[] = [
  {
    title: "Get your resume roasted",
    text: "Upload a PDF for a blunt opinion that quotes your own lines and says how to fix them, next to the checks hiring software runs. The file is read once and not stored.",
    className: "bg-tint-blush",
  },
  {
    title: "Defend what you wrote",
    text: "Upload your resume and be interviewed about the claims on it. This one runs on your own API key.",
    className: "bg-tint-jade",
  },
  {
    title: "Practise the interview",
    text: "Answer out loud and the interviewer follows up on what you said. You can type instead at any point.",
    className: "bg-deep text-deep-foreground",
    dark: true,
  },
  {
    title: "Track what you have sent",
    text: "Drag each application along as things happen, get reminded of the next step, and see which stage they tend to stop at.",
    className: "bg-tint-sun",
  },
];

/**
 * What happens after a job is found, each part shown as a picture of the thing
 * itself. The example text in the pictures is invented, and the page says so.
 * On a large screen the panels pile up as they are scrolled (globals.css).
 */
export function MarketingFeatures() {
  const pictures = [
    <ResumePicture key="resume" />,
    <ResumeInterviewPicture key="defend" />,
    <InterviewPicture key="interview" />,
    <BoardPicture key="board" />,
  ];

  return (
    <section id="what-it-does" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 md:py-28">
      <h2 className="rise max-w-3xl font-display text-4xl leading-[1.02] font-extrabold tracking-[-0.025em] sm:text-5xl md:text-6xl">
        Then it helps you get the interview
      </h2>

      <ul
        className="stack mt-12 grid gap-5 md:mt-16"
        style={{ "--n": PANELS.length } as React.CSSProperties}
      >
        {PANELS.map((panel, index) => (
          <li key={panel.title} style={{ "--i": index } as React.CSSProperties}>
            <InView
              className={cn(
                "grid gap-10 overflow-clip rounded-[2rem] px-6 pt-8 sm:px-10 sm:pt-10 lg:h-[29rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] lg:gap-16 lg:px-14 lg:pt-0",
                panel.className,
              )}
            >
              <div className="lg:self-center">
                <h3 className="font-display text-3xl leading-[1.05] font-bold tracking-tight sm:text-4xl lg:text-5xl">
                  {panel.title}
                </h3>
                <p
                  className={cn(
                    "mt-4 max-w-[34rem] text-base leading-relaxed sm:text-lg",
                    panel.dark ? "text-deep-foreground/85" : "text-foreground/85",
                  )}
                >
                  {panel.text}
                </p>
              </div>
              <div className="lg:self-end">{pictures[index]}</div>
            </InView>
          </li>
        ))}
      </ul>

      <ul className="mt-5 grid gap-5 lg:grid-cols-2">
        <Extra
          title="Learn what is missing"
          text="The skills your matched postings ask for and your profile lacks, with something to read for each."
        >
          <GapsPicture />
        </Extra>
        <Extra
          title="Know your industry"
          text="Salary ranges, demand and trends for your field. These are estimates written by an AI model, and the page says when."
        >
          <SalaryPicture />
        </Extra>
      </ul>

      <p className="mt-5 text-sm text-muted-foreground">
        The jobs, people and scores in these pictures are made up.
      </p>
    </section>
  );
}

function Extra({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <li className="rise rounded-[2rem] border-2 bg-card">
      <InView className="grid h-full gap-8 p-6 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-center sm:p-10">
        <div>
          <h3 className="font-display text-2xl leading-tight font-bold tracking-tight sm:text-3xl">
            {title}
          </h3>
          <p className="mt-3 leading-relaxed text-muted-foreground">{text}</p>
        </div>
        {children}
      </InView>
    </li>
  );
}

const GAPS = [
  { skill: "Terraform", width: "92%", color: "bg-raspberry" },
  { skill: "AWS", width: "68%", color: "bg-tangerine" },
  { skill: "Prometheus", width: "41%", color: "bg-jade" },
];

function GapsPicture() {
  return (
    <div className="space-y-3">
      {GAPS.map(({ skill, width, color }, index) => (
        <div key={skill}>
          <p className="text-sm font-semibold">{skill}</p>
          <div className="mt-1 h-3 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div
              className={cn("tally-in h-full rounded-full", color)}
              style={{ width, "--i": index } as React.CSSProperties}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

const RANGES = [
  { left: "8%", width: "38%", color: "bg-blush" },
  { left: "26%", width: "44%", color: "bg-cobalt" },
  { left: "48%", width: "50%", color: "bg-mulberry" },
];

function SalaryPicture() {
  return (
    <div className="space-y-4" aria-hidden="true">
      {RANGES.map(({ left, width, color }, index) => (
        <div key={color} className="relative h-6 rounded-full bg-muted">
          <div
            className={cn("tally-in absolute inset-y-0 rounded-full", color)}
            style={{ left, width, "--i": index } as React.CSSProperties}
          />
        </div>
      ))}
    </div>
  );
}

/** Its place in the order things happen, for the animations in globals.css. */
const at = (index: number) => ({ "--i": index }) as React.CSSProperties;

const SHADOW = "shadow-[0_18px_40px_-20px_oklch(0.24_0.1_328/0.5)]";

function ResumePicture() {
  return (
    <div className="relative mx-auto h-72 w-full max-w-xl sm:h-80">
      <div className="fan absolute inset-x-0 top-8 h-full [transform:rotate(7deg)] rounded-2xl bg-raspberry" />
      <div className="fan absolute inset-x-0 top-8 h-full [transform:rotate(-6deg)] rounded-2xl bg-tangerine" />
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
        <p className="mt-6 text-sm text-muted-foreground">
          <s className="strike no-underline">Responsible for improving the checkout service.</s>
        </p>
        <p className="pop mt-2 text-base leading-relaxed sm:text-lg" style={at(2)}>
          Cut checkout time{" "}
          <span className="marker-in marker" style={at(9)}>
            from 1.9 s to 600 ms
          </span>{" "}
          by moving price lookups{" "}
          <span className="marker-in marker" style={at(11)}>
            into Postgres
          </span>
          .
        </p>
        <div className="mt-5 space-y-2.5" aria-hidden="true">
          <div className="h-2 w-full rounded-full bg-muted" />
          <div className="h-2 w-11/12 rounded-full bg-muted" />
          <div className="h-2 w-4/5 rounded-full bg-muted" />
        </div>
      </div>
      <p className="absolute top-0 -right-1 rotate-6 sm:right-0">
        <span
          className="pop block rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          style={at(4)}
        >
          Now it has a number
        </span>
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
          Cut checkout time <span className="marker-in marker">from 1.9 s to 600 ms</span> by moving
          price lookups into Postgres.
        </p>
      </div>
      <p className="absolute right-2 bottom-6 left-0 rotate-2">
        <span
          className={cn(
            "pop block rounded-3xl rounded-tr-md bg-primary p-5 text-base leading-snug font-semibold text-primary-foreground sm:text-lg",
            SHADOW,
          )}
          style={at(2)}
        >
          How did you measure that, and which part of it was your work?
        </span>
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
      <p className="pop flex max-w-[92%] items-start gap-2.5 rounded-3xl rounded-bl-md bg-card p-4 leading-snug font-medium text-card-foreground">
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
            className={cn("voice flex-1 rounded-full", VOICE_COLORS[Math.floor(index / 5)])}
            style={{ height: `${height}%`, ...at(index) }}
          />
        ))}
      </div>
      <div
        className="pop flex items-center gap-4 rounded-3xl bg-card p-4 text-card-foreground"
        style={at(5)}
      >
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
      <div className="carry absolute top-[52%] left-[43%] w-[40%] [transform:rotate(-7deg)] sm:w-[34%]">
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
