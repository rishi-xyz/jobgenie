import "server-only";

import { log } from "@/lib/logger";
import { client } from "@/lib/prisma";
import { catalogueSkills, itemsForSkill } from "@/server/learning/catalog";
import { skillRadar, type SkillDemand } from "@/server/learning/gaps";

const logger = log("learning:plan");

/**
 * Assembling a plan.
 *
 * Deterministic on purpose. The gaps are counted across real postings, the
 * resources are real pages with their publishers' own reading times, and the
 * order follows the counts — so every line of a plan can be traced to a number
 * rather than to a model's sense of what a candidate should study.
 *
 * The model's one contribution comes later and separately (`rationale`, from
 * the action): a paragraph explaining the shape of the plan, grounded in these
 * numbers. If it is unavailable because the quota is gone, the plan still
 * exists and still works, which is the test every AI feature in this codebase
 * has to pass.
 */

export const PLAN_SKILLS = 6;
const ITEMS_PER_SKILL = 2;

/**
 * How much demand a gap needs before it earns a place in a plan.
 *
 * One posting out of forty mentioning a tool is noise, and the first live run
 * proved it: a sample where every skill appeared exactly once produced a plan
 * of four one-posting gaps, given equal weight to a skill a third of the
 * market asks for. A gap must now be asked for twice, or by a sixth of the
 * sample — whichever is the lower bar for that sample size.
 *
 * Under five postings there is no distribution to speak of, so the floor drops
 * to one: a new user with three matches gets a plan from what little is known,
 * and the page says how little that is.
 */
function meetsDemand(gap: SkillDemand, sampleSize: number): boolean {
  if (sampleSize < 5) return true;
  return gap.postings >= 2 || gap.share >= 1 / 6;
}

/**
 * Why a draft came back empty.
 *
 * Three very different situations, and telling a user "nothing to learn" for
 * all three is how a feature loses their trust: no matches to count from, a
 * profile that already covers what the market asks, and a sample too thin for
 * any one gap to be worth an evening are each answered differently.
 */
export type EmptyReason = "no-matches" | "covered" | "thin-demand" | "no-resources";

export type PlanDraft = {
  reason: EmptyReason | null;
  skills: {
    skill: string;
    postings: number;
    share: number;
    items: { id: string; title: string; url: string; estimatedMinutes: number | null }[];
  }[];
  /** Gaps with no resource found, named rather than silently dropped. */
  uncovered: string[];
  totalMinutes: number;
  sampleSize: number;
};

/**
 * Builds a draft from the radar, fetching resources for gaps the catalogue
 * does not cover yet.
 *
 * The catalogue is filled on demand rather than by a nightly crawl of every
 * skill in existence: a gap is only worth resources once somebody actually
 * has it.
 */
export async function draftPlan(
  userId: string,
  options: { signal?: AbortSignal; skills?: number } = {},
): Promise<PlanDraft> {
  const radar = await skillRadar(userId);
  const wanted = radar.gaps
    .filter((gap) => meetsDemand(gap, radar.sampleSize))
    .slice(0, options.skills ?? PLAN_SKILLS);

  if (wanted.length === 0) {
    return {
      reason: radar.empty
        ? "no-matches"
        : radar.gaps.length === 0
          ? "covered"
          : // Gaps exist, but none is asked for often enough to be worth an
            // evening yet.
            "thin-demand",
      skills: [],
      uncovered: [],
      totalMinutes: 0,
      sampleSize: radar.sampleSize,
    };
  }

  const missing = await uncatalogued(wanted);
  if (missing.length > 0) {
    await catalogueSkills(missing, { signal: options.signal });
  }

  const skills: PlanDraft["skills"] = [];
  const uncovered: string[] = [];
  let totalMinutes = 0;
  // One article should not appear under two skills in the same plan: the
  // unique constraint on (planId, itemId) would reject the second, and a
  // duplicate step reads as padding.
  const used = new Set<string>();

  for (const gap of wanted) {
    const candidates = await itemsForSkill(gap.skill, ITEMS_PER_SKILL);
    const chosen = rank(candidates)
      .filter((item) => !used.has(item.id))
      .slice(0, ITEMS_PER_SKILL);

    if (chosen.length === 0) {
      uncovered.push(gap.skill);
      continue;
    }

    for (const item of chosen) {
      used.add(item.id);
      totalMinutes += item.estimatedMinutes ?? 0;
    }

    skills.push({
      skill: gap.skill,
      postings: gap.postings,
      share: gap.share,
      items: chosen.map((item) => ({
        id: item.id,
        title: item.title,
        url: item.url,
        estimatedMinutes: item.estimatedMinutes,
      })),
    });
  }

  return {
    reason: skills.length === 0 ? "no-resources" : null,
    skills,
    uncovered,
    totalMinutes,
    sampleSize: radar.sampleSize,
  };
}

/**
 * Shortest first among the recent.
 *
 * A plan whose first step is a 40-minute read is a plan nobody starts, so
 * length decides between articles that are otherwise comparable. An item with
 * no estimate sorts last: an unknown length is a risk to someone's evening.
 */
function rank<T extends { estimatedMinutes: number | null }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const left = a.estimatedMinutes ?? Number.MAX_SAFE_INTEGER;
    const right = b.estimatedMinutes ?? Number.MAX_SAFE_INTEGER;
    return left - right;
  });
}

/** Which of these skills the catalogue has nothing for yet. */
async function uncatalogued(gaps: SkillDemand[]): Promise<string[]> {
  const missing: string[] = [];

  for (const gap of gaps) {
    const count = await client.learningItem.count({ where: { skills: { has: gap.skill } } });
    if (count === 0) missing.push(gap.skill);
  }

  return missing;
}

/**
 * Saves a draft as the user's active plan.
 *
 * One active plan at a time, and the previous one is deactivated rather than
 * deleted: a user who finished four of six items last month should be able to
 * see that they did.
 */
export async function savePlan(
  userId: string,
  draft: PlanDraft,
  input: { title: string; rationale: string | null },
): Promise<string> {
  const flat = draft.skills.flatMap((entry) =>
    entry.items.map((item) => ({ itemId: item.id, targetSkill: entry.skill })),
  );

  if (flat.length === 0) throw new Error("There is nothing to put in a plan yet");

  const planId = await client.$transaction(async (tx) => {
    await tx.learningPlan.updateMany({
      where: { userId, isActive: true },
      data: { isActive: false },
    });

    const plan = await tx.learningPlan.create({
      data: {
        userId,
        title: input.title,
        rationale: input.rationale,
        isActive: true,
        items: {
          create: flat.map((entry, index) => ({
            itemId: entry.itemId,
            targetSkill: entry.targetSkill,
            // Position is explicit: the order is the argument the plan makes,
            // and "whatever the database returns" is not an order.
            position: index,
          })),
        },
      },
      select: { id: true },
    });

    return plan.id;
  });

  logger.info({ userId, planId, items: flat.length }, "learning plan saved");
  return planId;
}

export async function getActivePlan(userId: string) {
  return client.learningPlan.findFirst({
    where: { userId, isActive: true },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      rationale: true,
      createdAt: true,
      items: {
        orderBy: { position: "asc" },
        select: {
          id: true,
          position: true,
          targetSkill: true,
          completedAt: true,
          item: {
            select: {
              id: true,
              title: true,
              url: true,
              provider: true,
              type: true,
              estimatedMinutes: true,
              summary: true,
            },
          },
        },
      },
    },
  });
}

export type ActivePlan = NonNullable<Awaited<ReturnType<typeof getActivePlan>>>;

/** Progress, computed rather than stored, so it cannot drift from the items. */
export function planProgress(plan: ActivePlan) {
  const done = plan.items.filter((item) => item.completedAt !== null);
  const minutes = plan.items.reduce((sum, item) => sum + (item.item.estimatedMinutes ?? 0), 0);
  const minutesDone = done.reduce((sum, item) => sum + (item.item.estimatedMinutes ?? 0), 0);

  return {
    done: done.length,
    total: plan.items.length,
    percent: plan.items.length === 0 ? 0 : Math.round((done.length / plan.items.length) * 100),
    minutes,
    minutesLeft: minutes - minutesDone,
  };
}
