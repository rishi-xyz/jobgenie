import { getLearningOverview } from "@/actions/learning";
import { IndustryDigest } from "@/components/learning/industry-digest";
import { LearningPlanCard } from "@/components/learning/learning-plan";
import { SkillRadar } from "@/components/learning/skill-radar";
import { requireUser } from "@/server/auth/require-user";

export const dynamic = "force-dynamic";

/**
 * /learn — what to learn next, and why.
 *
 * Every number on this page is counted: the gaps come from the postings this
 * user is matched against, the reading times come from the publishers, and the
 * stories come from a feed. The only generated text is the plan's rationale,
 * and the page works without it.
 */
export default async function LearnPage() {
  await requireUser("/learn");
  const { radar, plan, progress, updates, industry } = await getLearningOverview();

  return (
    <div className="container mx-auto space-y-6 py-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Learn</h1>
        <p className="text-muted-foreground text-sm">
          Counted from the roles you are matching, not from a list of what is popular.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <SkillRadar radar={radar} />
          <LearningPlanCard plan={plan} progress={progress} radar={radar} />
        </div>

        <div className="lg:col-span-2">
          <IndustryDigest updates={updates} industry={industry} />
        </div>
      </div>
    </div>
  );
}
