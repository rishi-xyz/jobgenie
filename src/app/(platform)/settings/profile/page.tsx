import type { Metadata } from "next";

import { ProfileForm, type ProfileDefaults } from "@/components/settings/profile-form";
import { industries } from "@/data/industries";
import { requireUser } from "@/server/auth/require-user";

export const metadata: Metadata = {
  title: "Profile settings | JobGenie",
};

export default async function ProfileSettingsPage() {
  // requireUser, not requireOnboardedUser: someone who abandoned onboarding
  // should still be able to reach this page and finish setting themselves up.
  const user = await requireUser("/settings/profile");
  const profile = user.profile;

  const defaults: ProfileDefaults = {
    industry: profile?.industry ?? "",
    subIndustry: profile?.subIndustry ?? "",
    headline: profile?.headline ?? "",
    bio: profile?.bio ?? "",
    location: profile?.location ?? "",
    experience: profile?.yearsExperience?.toString() ?? "",
    seniority: profile?.seniority ?? "",
    workMode: profile?.workMode ?? "",
    skills: profile?.skills.join(", ") ?? "",
    targetRoles: profile?.targetRoles.join(", ") ?? "",
    // Stored as minor units; shown as whole currency units.
    salaryExpectation:
      profile?.salaryExpectation != null
        ? Math.round(profile.salaryExpectation / 100).toString()
        : "",
    salaryCurrency: profile?.salaryCurrency ?? "",
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold">Profile</h2>
        <p className="text-sm text-muted-foreground">
          What job matching, interviews and learning know about you.
        </p>
      </div>

      <ProfileForm industries={industries} defaults={defaults} />
    </div>
  );
}
