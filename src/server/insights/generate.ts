import "server-only";

import type { IndustryInsight } from "@/generated/prisma/client";
import { client } from "@/lib/prisma";
import {
  buildIndustryInsightsPrompt,
  industryInsightsSchema,
  type IndustryInsightsOutput,
} from "@/server/ai/prompts/industry-insights";
import { runStructured } from "@/server/ai/run";

/**
 * Industry-insight generation, independent of who asked for it.
 *
 * This lives outside `src/actions` because two callers need it and only one of
 * them is a user: the dashboard regenerates insights on demand, and
 * `cron:insights:refresh` regenerates them on a schedule. Importing an action
 * module from the scheduler would drag "use server" — and a form-submission
 * contract — into a background job.
 */

export const INSIGHT_TTL_MS = 7 * 24 * 60 * 60 * 1_000;

export async function generateIndustryInsights(
  userId: string,
  industrySlug: string,
): Promise<IndustryInsightsOutput> {
  const { system, prompt, schemaName, schemaDescription } = buildIndustryInsightsPrompt({
    industrySlug,
  });

  const { object } = await runStructured({
    userId,
    feature: "INDUSTRY_INSIGHTS",
    schema: industryInsightsSchema,
    system,
    prompt,
    schemaName,
    schemaDescription,
  });

  return object;
}

/** Stores a generated insight and moves its `nextUpdate` a week out. */
export async function saveIndustryInsights(
  slug: string,
  insights: IndustryInsightsOutput,
): Promise<IndustryInsight> {
  const data = {
    ...insights,
    salaryRanges: insights.salaryRanges as never,
    lastUpdated: new Date(),
    nextUpdate: new Date(Date.now() + INSIGHT_TTL_MS),
  };

  return client.industryInsight.upsert({
    where: { slug },
    create: { slug, ...data },
    update: data,
  });
}
