import { redirect } from "next/navigation";
import { industries } from "@/data/industries";
import OnboardingForm from "@/components/onboarding/onboarding-form";
import { getOnboardingStatus } from "@/actions/user";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  // Check if user is already onboarded
  const { isOnboarded } = await getOnboardingStatus();

  if (isOnboarded) {
    redirect("/dashboard");
  }

  return (
    <main>
      <OnboardingForm industries={industries} />
    </main>
  );
}
