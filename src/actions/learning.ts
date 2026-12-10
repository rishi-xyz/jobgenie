"use server";

import { revalidatePath } from "next/cache";

import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import { runStructured } from "@/server/ai/run";
import {
  buildLearningPlanPrompt,
  learningPlanSchema,
} from "@/server/ai/prompts/learning-plan";
import { aiResult, type AiActionResult } from "@/server/ai/result";
import { requireUserForAction } from "@/server/auth/require-user";
import { recentUpdates } from "@/server/learning/digest";
import { skillRadar, type GapRadar } from "@/server/learning/gaps";
import {
  draftPlan,
  getActivePlan,
  planProgress,
  savePlan,
  type ActivePlan,
  type EmptyReason,
} from "@/server/learning/plan";

const logger = log("learning:actions");

/** Why there is no plan, said in the terms the user can act on. */
const EMPTY_MESSAGES: Record<EmptyReason, string> = {
  "no-matches": "Match some jobs first — a plan built on no postings would be a guess.",
  covered:
    "Nothing to learn from your matches right now: your resume already covers what they ask for.",
  "thin-demand":
    "Your matched postings do not agree on anything you are missing yet. Save more jobs and this sharpens up.",
  "no-resources":
    "Found the gaps, but nothing worth reading for them. Worth trying again in a day or two.",
};

/** Everything the /learn page renders, in one round trip. */
export async function getLearningOverview(): Promise<{
  radar: GapRadar;
  plan: ActivePlan | null;
  progress: ReturnType<typeof planProgress> | null;
  updates: Awaited<ReturnType<typeof recentUpdates>>;
  industry: string | null;
}> {
  const user = await requireUserForAction();

  const [radar, plan, updates] = await Promise.all([
    skillRadar(user.id),
    getActivePlan(user.id),
    recentUpdates(user.profile?.industry ?? null),
  ]);

  return {
    radar,
    plan,
    progress: plan ? planProgress(plan) : null,
    updates,
    industry: user.profile?.industry ?? null,
  };
}

/**
 * Builds a plan.
 *
 * The draft is assembled first and the model is asked for a rationale second,
 * so a quota failure costs the user a paragraph rather than the plan. That is
 * why the model call is wrapped separately instead of the whole action being
 * one `aiResult`.
 */
export async function buildLearningPlan(): Promise<
  AiActionResult<{ planId: string; skills: number; items: number; rationale: string | null }>
> {
  const user = await requireUserForAction();

  const draft = await draftPlan(user.id);
  if (draft.skills.length === 0) {
    return {
      ok: false,
      code: null,
      message: EMPTY_MESSAGES[draft.reason ?? "no-resources"],
      byokWouldHelp: false,
    };
  }

  const { system, prompt, schemaName, schemaDescription } = buildLearningPlanPrompt({
    industry: user.profile?.industry ?? null,
    seniority: user.profile?.seniority ?? null,
    targetRoles: user.profile?.targetRoles ?? [],
    sampleSize: draft.sampleSize,
    gaps: draft.skills.map((entry) => ({
      skill: entry.skill,
      postings: entry.postings,
      items: entry.items.length,
    })),
    covered: [],
  });

  // Best effort, deliberately: the plan is already real without it.
  let narrated: { title: string; rationale: string } | null = null;
  const narration = await aiResult(async () => {
    const { object } = await runStructured({
      userId: user.id,
      feature: "LEARNING_PLAN",
      schema: learningPlanSchema,
      system,
      prompt,
      schemaName,
      schemaDescription,
    });
    return object;
  });

  if (narration.ok) {
    narrated = { title: narration.data.title, rationale: narration.data.rationale };
  } else {
    logger.info({ code: narration.code }, "plan saved without a rationale");
  }

  const planId = await savePlan(user.id, draft, {
    title:
      narrated?.title ??
      `${draft.skills
        .slice(0, 3)
        .map((entry) => entry.skill)
        .join(", ")} — from ${draft.sampleSize} matched postings`,
    rationale: narrated?.rationale ?? null,
  });

  revalidatePath("/learn");

  return {
    ok: true,
    data: {
      planId,
      skills: draft.skills.length,
      items: draft.skills.reduce((sum, entry) => sum + entry.items.length, 0),
      rationale: narrated?.rationale ?? null,
    },
  };
}

/** Marks a plan item done, or undoes it. Scoped to the caller's own plan. */
export async function toggleLearningItem(planItemId: string, done: boolean) {
  const user = await requireUserForAction();

  const { count } = await client.learningPlanItem.updateMany({
    where: { id: planItemId, plan: { userId: user.id } },
    data: { completedAt: done ? new Date() : null },
  });

  if (count === 0) throw new Error("That item is not in one of your plans");

  revalidatePath("/learn");
}
