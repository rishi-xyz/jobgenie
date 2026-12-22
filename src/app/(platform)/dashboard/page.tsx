import Link from "next/link";

import DashboardView from "@/components/dashboard/dashboard-view";
import { getIndustryInsights } from "@/actions/dashboard";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
      <div className="container mx-auto">
        <Card>
          <CardContent className="space-y-3 py-12 text-center">
            <p className="font-medium">Industry insights are not available yet</p>
            <p className="mx-auto max-w-prose text-sm text-muted-foreground">{error.userMessage}</p>
            {KEY_FIXES.has(error.code) ? (
              <Button asChild variant="outline">
                <Link href="/settings/models">Add your own API key</Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!insights) {
    return (
      <div className="container mx-auto">
        <Card>
          <CardContent className="py-12 text-center">
            <p className="font-medium">No industry insights yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Finish setting your industry and specialisation to see salary ranges, demand and
              trends for your field.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto">
      <DashboardView insights={insights} />
    </div>
  );
}
