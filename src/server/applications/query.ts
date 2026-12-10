import "server-only";

import type { ApplicationStage } from "@/generated/prisma/enums";
import { client } from "@/lib/prisma";

/**
 * Reading the tracker.
 *
 * The board is small by nature — nobody has ten thousand open applications —
 * so this loads a user's whole pipeline in one query and groups it in memory,
 * rather than paginating six columns independently.
 */

/** Left to right on the board. REJECTED and WITHDRAWN are shown separately. */
export const BOARD_STAGES = ["SAVED", "APPLIED", "SCREEN", "INTERVIEW", "OFFER"] as const;
export const CLOSED_STAGES = ["REJECTED", "WITHDRAWN"] as const;

/**
 * The order a pipeline actually moves in, for "furthest stage reached".
 * REJECTED and WITHDRAWN are outcomes, not depths, so they are not in it.
 */
export const STAGE_DEPTH: Record<ApplicationStage, number> = {
  SAVED: 0,
  APPLIED: 1,
  SCREEN: 2,
  INTERVIEW: 3,
  OFFER: 4,
  REJECTED: -1,
  WITHDRAWN: -1,
};

export type ApplicationCard = {
  id: string;
  stage: ApplicationStage;
  /** Null for a posting entered by hand. */
  jobId: string | null;
  title: string;
  company: string;
  /** Where "open the posting" goes: the board's job, or the typed-in URL. */
  url: string | null;
  location: string | null;
  isRemote: boolean;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  score: number | null;
  appliedAt: Date | null;
  nextAction: string | null;
  nextActionAt: Date | null;
  notes: string | null;
  updatedAt: Date;
  createdAt: Date;
  /** True when nextActionAt is today or in the past. */
  overdue: boolean;
};

export type ApplicationBoard = {
  columns: { stage: ApplicationStage; applications: ApplicationCard[] }[];
  closed: ApplicationCard[];
  dueSoon: ApplicationCard[];
  stats: FunnelStats;
};

export type FunnelStats = {
  total: number;
  /** Applications that ever reached each stage, not those sitting in it. */
  reached: Record<ApplicationStage, number>;
  /** Share of applications that reached each stage, 0-1. */
  conversion: { stage: ApplicationStage; from: ApplicationStage; rate: number }[];
  active: number;
  rejected: number;
  withdrawn: number;
};

function toCard(application: {
  id: string;
  stage: ApplicationStage;
  jobId: string | null;
  manualTitle: string | null;
  manualCompany: string | null;
  manualUrl: string | null;
  appliedAt: Date | null;
  nextAction: string | null;
  nextActionAt: Date | null;
  notes: string | null;
  updatedAt: Date;
  createdAt: Date;
  job: {
    title: string;
    company: string;
    url: string;
    location: string | null;
    isRemote: boolean;
    salaryMin: number | null;
    salaryMax: number | null;
    salaryCurrency: string | null;
    matches: { score: number }[];
  } | null;
}): ApplicationCard {
  const job = application.job;

  return {
    id: application.id,
    stage: application.stage,
    jobId: application.jobId,
    /**
     * A manual entry has no job row, and a tracked posting can be pruned out
     * from under one — retention drops postings a source no longer lists, and
     * `Application.jobId` is `onDelete: SetNull`. So the manual fields are the
     * fallback, and "Untitled role" is the last resort rather than a crash.
     */
    title: job?.title ?? application.manualTitle ?? "Untitled role",
    company: job?.company ?? application.manualCompany ?? "Unknown company",
    url: job?.url ?? application.manualUrl ?? null,
    location: job?.location ?? null,
    isRemote: job?.isRemote ?? false,
    salaryMin: job?.salaryMin ?? null,
    salaryMax: job?.salaryMax ?? null,
    salaryCurrency: job?.salaryCurrency ?? null,
    score: job?.matches[0]?.score ?? null,
    appliedAt: application.appliedAt,
    nextAction: application.nextAction,
    nextActionAt: application.nextActionAt,
    notes: application.notes,
    updatedAt: application.updatedAt,
    createdAt: application.createdAt,
    overdue: application.nextActionAt !== null && application.nextActionAt <= new Date(),
  };
}

export async function getApplicationBoard(userId: string): Promise<ApplicationBoard> {
  const applications = await client.application.findMany({
    where: { userId },
    orderBy: [{ nextActionAt: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
    include: {
      job: {
        select: {
          title: true,
          company: true,
          url: true,
          location: true,
          isRemote: true,
          salaryMin: true,
          salaryMax: true,
          salaryCurrency: true,
          matches: { where: { userId }, select: { score: true }, take: 1 },
        },
      },
    },
  });

  const cards = applications.map(toCard);

  const columns = BOARD_STAGES.map((stage) => ({
    stage: stage as ApplicationStage,
    applications: cards.filter((card) => card.stage === stage),
  }));

  return {
    columns,
    closed: cards.filter((card) => card.stage === "REJECTED" || card.stage === "WITHDRAWN"),
    // Soonest first; the list is already sorted that way.
    dueSoon: cards.filter(
      (card) =>
        card.nextActionAt !== null &&
        card.nextActionAt <= new Date(Date.now() + 7 * 86_400_000) &&
        card.stage !== "REJECTED" &&
        card.stage !== "WITHDRAWN",
    ),
    stats: await getFunnelStats(userId),
  };
}

/**
 * The funnel, measured from the event log rather than from current stages.
 *
 * This is the whole reason `ApplicationEvent` exists. Counting applications by
 * the stage they are *in* gives a funnel where a rejection after three
 * interviews counts as zero interviews — so the more of the process someone
 * survives, the worse their funnel looks. Counting the furthest stage each
 * application ever reached is the number people actually want: "I applied 40
 * times, got 9 screens, 4 interviews, 1 offer."
 */
export async function getFunnelStats(userId: string): Promise<FunnelStats> {
  const applications = await client.application.findMany({
    where: { userId },
    select: {
      stage: true,
      events: { select: { toStage: true } },
    },
  });

  const reached: Record<ApplicationStage, number> = {
    SAVED: 0,
    APPLIED: 0,
    SCREEN: 0,
    INTERVIEW: 0,
    OFFER: 0,
    REJECTED: 0,
    WITHDRAWN: 0,
  };

  for (const application of applications) {
    // The current stage counts too: a row created straight into APPLIED by the
    // manual-entry form has one event, but an older one might have none.
    const depths = [application.stage, ...application.events.map((event) => event.toStage)].map(
      (stage) => STAGE_DEPTH[stage],
    );
    const furthest = Math.max(...depths);

    // Every stage up to the furthest was passed through, whether or not an
    // event recorded it — someone dragging a card from SAVED to INTERVIEW did
    // have a screen.
    for (const stage of BOARD_STAGES) {
      if (STAGE_DEPTH[stage] <= furthest) reached[stage]++;
    }

    if (application.stage === "REJECTED") reached.REJECTED++;
    if (application.stage === "WITHDRAWN") reached.WITHDRAWN++;
  }

  const conversion = BOARD_STAGES.slice(1).map((stage, index) => {
    const from = BOARD_STAGES[index];
    return {
      stage: stage as ApplicationStage,
      from: from as ApplicationStage,
      rate: reached[from] === 0 ? 0 : reached[stage] / reached[from],
    };
  });

  return {
    total: applications.length,
    reached,
    conversion,
    active: applications.filter(
      (application) => application.stage !== "REJECTED" && application.stage !== "WITHDRAWN",
    ).length,
    rejected: reached.REJECTED,
    withdrawn: reached.WITHDRAWN,
  };
}

export type ApplicationDetail = ApplicationCard & {
  events: {
    id: string;
    fromStage: ApplicationStage | null;
    toStage: ApplicationStage;
    note: string | null;
    occurredAt: Date;
  }[];
  /** Cover letters written for this posting, if any. */
  coverLetters: { id: string; jobTitle: string; createdAt: Date }[];
};

export async function getApplication(
  applicationId: string,
  userId: string,
): Promise<ApplicationDetail | null> {
  const application = await client.application.findFirst({
    // Scoped by userId in the same query rather than checked afterwards: an
    // id from a URL is not proof of ownership.
    where: { id: applicationId, userId },
    include: {
      job: {
        select: {
          title: true,
          company: true,
          url: true,
          location: true,
          isRemote: true,
          salaryMin: true,
          salaryMax: true,
          salaryCurrency: true,
          matches: { where: { userId }, select: { score: true }, take: 1 },
        },
      },
      events: { orderBy: { occurredAt: "desc" } },
    },
  });

  if (!application) return null;

  const coverLetters = application.jobId
    ? await client.coverLetter.findMany({
        where: { userId, jobId: application.jobId },
        orderBy: { createdAt: "desc" },
        select: { id: true, jobTitle: true, createdAt: true },
      })
    : [];

  return {
    ...toCard(application),
    events: application.events.map((event) => ({
      id: event.id,
      fromStage: event.fromStage,
      toStage: event.toStage,
      note: event.note,
      occurredAt: event.occurredAt,
    })),
    coverLetters,
  };
}
