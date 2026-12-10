import type { ApplicationStage } from "@/generated/prisma/enums";

/**
 * How each stage is labelled and coloured, in one place.
 *
 * The enum's own names are shouted database identifiers; these are what a
 * person reads. Keeping them here rather than inline in the board means the
 * card, the column header, the timeline and the funnel cannot disagree about
 * what "SCREEN" is called.
 */
export const STAGE_LABELS: Record<ApplicationStage, string> = {
  SAVED: "Saved",
  APPLIED: "Applied",
  SCREEN: "Screening",
  INTERVIEW: "Interviewing",
  OFFER: "Offer",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
};

export const STAGE_ACCENTS: Record<ApplicationStage, string> = {
  SAVED: "bg-slate-500",
  APPLIED: "bg-sky-500",
  SCREEN: "bg-violet-500",
  INTERVIEW: "bg-amber-500",
  OFFER: "bg-emerald-500",
  REJECTED: "bg-rose-500",
  WITHDRAWN: "bg-zinc-500",
};

export const ALL_STAGES: ApplicationStage[] = [
  "SAVED",
  "APPLIED",
  "SCREEN",
  "INTERVIEW",
  "OFFER",
  "REJECTED",
  "WITHDRAWN",
];
