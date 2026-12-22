import { redirect } from "next/navigation";
import { industries } from "@/data/industries";
import OnboardingForm from "@/components/onboarding/onboarding-form";
import { getOnboardingStatus } from "@/actions/user";
import { requireUser } from "@/server/auth/require-user";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  // The page's own session check, redirecting. The proxy only sees that a
  // cookie exists, and the action below throws on a stale one, which used
  // to render the error screen instead of sending the visitor to sign-in.
  await requireUser("/onboarding");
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
