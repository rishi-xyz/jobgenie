"use server";

import { revalidatePath } from "next/cache";

import type { Seniority, WorkMode } from "@/generated/prisma/enums";
import { buildIndustrySlug } from "@/lib/industry-slug";
import { client } from "@/lib/prisma";
import { requireUserForAction } from "@/server/auth/require-user";

type UpdateProfileInput = {
  industry: string;
  subIndustry: string;
  experience: number;
  bio?: string | null;
  skills?: string[];
};

/**
 * Completes or updates onboarding.
 *
 * Changes from the previous version:
 *  - writes Profile, not User, so the Better Auth model stays untouched
 *  - no longer seeds a placeholder IndustryInsight with demandLevel: "0" and
 *    marketOutlook: "0"; the FK is simply left null until real insights exist
 *  - the user row is fetched once by requireUserForAction() instead of twice
 */
export async function updateProfile(input: UpdateProfileInput) {
  const user = await requireUserForAction();

  const industrySlug = buildIndustrySlug(input.industry, input.subIndustry);

  // Only link the FK when the insight row exists. Generating it is the
  // dashboard's job, so onboarding no longer writes placeholder rows whose
  // only purpose was to be overwritten.
  const insight = industrySlug
    ? await client.industryInsight.findUnique({
        where: { slug: industrySlug },
        select: { slug: true },
      })
    : null;

  const data = {
    industry: input.industry,
    subIndustry: input.subIndustry,
    industrySlug: insight ? industrySlug : null,
    yearsExperience: input.experience,
    bio: input.bio ?? null,
    skills: input.skills ?? [],
    onboardedAt: new Date(),
  };

  const profile = await client.profile.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...data },
    update: data,
  });

  revalidatePath("/dashboard");
  revalidatePath("/onboarding");
  return { success: true, profile };
}

export async function getOnboardingStatus() {
  const user = await requireUserForAction();
  return { isOnboarded: Boolean(user.profile?.onboardedAt) };
}

type UpdateProfileSettingsInput = {
  industry: string;
  subIndustry: string;
  experience: number;
  headline?: string;
  bio?: string;
  location?: string;
  seniority?: Seniority | "";
  workMode?: WorkMode | "";
  skills: string[];
  targetRoles: string[];
  salaryExpectation?: number;
  salaryCurrency?: string;
};

/**
 * Full profile update from /settings/profile.
 *
 * Separate from `updateProfile` on purpose: that one is the onboarding path and
 * sets `onboardedAt`. This one never touches `onboardedAt`, so saving settings
 * cannot accidentally re-onboard — or un-onboard — an existing user.
 */
export async function updateProfileSettings(input: UpdateProfileSettingsInput) {
  const user = await requireUserForAction();

  const industrySlug = buildIndustrySlug(input.industry, input.subIndustry);
  const insight = industrySlug
    ? await client.industryInsight.findUnique({
        where: { slug: industrySlug },
        select: { slug: true },
      })
    : null;

  const data = {
    industry: input.industry,
    subIndustry: input.subIndustry,
    // Left null until the insight row exists; the dashboard creates it.
    industrySlug: insight ? industrySlug : null,
    yearsExperience: input.experience,
    headline: input.headline ?? null,
    bio: input.bio ?? null,
    location: input.location ?? null,
    seniority: input.seniority ? input.seniority : null,
    workMode: input.workMode ? input.workMode : null,
    skills: input.skills,
    targetRoles: input.targetRoles,
    // The column holds minor units to keep money off floats. This assumes a
    // two-decimal currency; zero-decimal ones (JPY, KRW) would need a lookup,
    // which is not worth a table until the app actually shows salaries.
    salaryExpectation:
      input.salaryExpectation === undefined ? null : Math.round(input.salaryExpectation * 100),
    salaryCurrency: input.salaryCurrency ?? null,
  };

  const profile = await client.profile.upsert({
    where: { userId: user.id },
    // A settings save on a user with no profile row still needs onboardedAt,
    // or requireOnboardedUser() would bounce them back to /onboarding forever.
    create: { userId: user.id, ...data, onboardedAt: new Date() },
    update: data,
  });

  revalidatePath("/settings/profile");
  revalidatePath("/dashboard");
  return { success: true, profile };
}
