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
  SAVED: "bg-blush",
  APPLIED: "bg-cobalt",
  SCREEN: "bg-mulberry",
  INTERVIEW: "bg-tangerine",
  OFFER: "bg-jade",
  REJECTED: "bg-destructive",
  WITHDRAWN: "bg-muted-foreground",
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
