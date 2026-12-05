import DashboardView from "@/components/dashboard/dashboard-view";
import { getIndustryInsights } from "@/actions/dashboard";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  // getIndustryInsights() calls requireOnboardedUser(), which redirects to
  // /sign-in or /onboarding as needed, so the page no longer duplicates that
  // check.
  const insights = await getIndustryInsights();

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
