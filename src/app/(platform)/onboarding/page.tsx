import { redirect } from "next/navigation";
import { industries } from "@/data/industries";
import { PageHeader } from "@/components/globals/page-header";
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
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        title="Tell us what you do"
        description="Your industry and skills decide which postings are scored highly for you. It takes about a minute, and everything can be changed later in Settings."
      />
      <OnboardingForm industries={industries} />
    </div>
  );
}
