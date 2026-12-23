import { TrendingUp } from "lucide-react";
import Link from "next/link";

import DashboardView from "@/components/dashboard/dashboard-view";
import { getIndustryInsights } from "@/actions/dashboard";
import { EmptyState } from "@/components/globals/empty-state";
import { Button } from "@/components/ui/button";
import { AiError } from "@/server/ai/errors";

export const dynamic = "force-dynamic";

/** The failures a user's own key fixes, so the card offers the way to add one. */
const KEY_FIXES = new Set(["QUOTA_EXCEEDED", "NO_PROVIDER"]);

export default async function DashboardPage() {
  // getIndustryInsights() calls requireOnboardedUser(), which redirects to
  // /sign-in or /onboarding as needed, so the page no longer duplicates that
  // check.
  let insights: Awaited<ReturnType<typeof getIndustryInsights>>;
  try {
    insights = await getIndustryInsights();
  } catch (error) {
    /**
     * A first visit generates the insight, and with nothing older to fall back
     * on a failed generation used to escape to Next's bare "Application error"
     * screen: a new user out of tokens, or arriving while the provider was
     * down, saw a crash. The error already carries a message written for them.
     * Anything that is not an AI failure, a redirect included, is rethrown.
     */
    if (!(error instanceof AiError)) throw error;
    return (
      <EmptyState
        icon={TrendingUp}
        title="Industry insights are not available yet"
        description={error.userMessage}
        action={
          KEY_FIXES.has(error.code) ? (
            <Button asChild variant="outline">
              <Link href="/settings/models">Add your own API key</Link>
            </Button>
          ) : undefined
        }
      />
    );
  }

  if (!insights) {
    return (
      <EmptyState
        icon={TrendingUp}
        title="No industry insights yet"
        description="Set your industry and specialization to see salary ranges, demand and trends for your field."
        action={
          <Button asChild variant="outline">
            <Link href="/settings/profile">Set your industry</Link>
          </Button>
        }
      />
    );
  }

  return <DashboardView insights={insights} />;
}
