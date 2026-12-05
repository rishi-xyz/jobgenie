"use server";

import { buildIndustrySlug } from "@/lib/industry-slug";
import { log } from "@/lib/logger";
import { client } from "@/lib/prisma";
import { requireOnboardedUser } from "@/server/auth/require-user";
import {
  buildIndustryInsightsPrompt,
  industryInsightsSchema,
  type IndustryInsightsOutput,
} from "@/server/ai/prompts/industry-insights";
import { runStructured } from "@/server/ai/run";
import type { IndustryInsight } from "@/generated/prisma/client";

const logger = log("dashboard");

/**
 * Asks the model for industry data.
 *
 * Everything this function used to do by hand is now the gateway's job. Gone
 * from here: the `new GoogleGenerativeAI(env.GEMINI_API_KEY)` at module scope,
 * the markdown-fence strip, the bare `JSON.parse`, the two string->enum lookup
 * tables, and the defensive field-by-field coercion that existed only because
 * nothing validated the shape.
 *
 * `runStructured` returns a value already validated against
 * `industryInsightsSchema`, whose `demandLevel` and `marketOutlook` are the
 * Prisma enums — so the result can go straight into the upsert.
 */
export async function generateAIInsights(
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

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Industry insights for the signed-in user, regenerating when stale.
 *
 * The old condition was a falsy check across several fields, so a legitimate
 * growthRate of 0 or an empty array triggered a fresh Gemini call on EVERY
 * page load, while a fully-populated row was never refreshed at all. It now
 * reads `nextUpdate`, which the schema has always had and nothing ever used.
 */
export async function getIndustryInsights(): Promise<IndustryInsight | null> {
  const user = await requireOnboardedUser("/dashboard");

  const slug =
    user.profile?.industrySlug ??
    buildIndustrySlug(user.profile?.industry, user.profile?.subIndustry);
  if (!slug) return null;

  const existing = await client.industryInsight.findUnique({ where: { slug } });
  if (existing && existing.nextUpdate > new Date()) return existing;

  let insights: IndustryInsightsOutput;
  try {
    insights = await generateAIInsights(user.id, slug);
  } catch (error) {
    // Stale data beats no dashboard. A refresh failing because the user is out
    // of tokens, or because no provider is configured, should not blank the
    // page they already had — it should just serve the older insight.
    if (existing) {
      logger.warn(
        { slug, err: error instanceof Error ? error.message : "unknown" },
        "insight refresh failed, serving stale row",
      );
      return existing;
    }
    throw error;
  }

  const data = {
    ...insights,
    salaryRanges: insights.salaryRanges as never,
    lastUpdated: new Date(),
    nextUpdate: new Date(Date.now() + WEEK_MS),
  };

  const saved = await client.industryInsight.upsert({
    where: { slug },
    create: { slug, ...data },
    update: data,
  });

  // Onboarding deliberately leaves the FK null until the insight row exists,
  // so attach it the first time one is generated.
  if (user.profile && !user.profile.industrySlug) {
    await client.profile.update({
      where: { userId: user.id },
      data: { industrySlug: saved.slug },
    });
  }

  return saved;
}
