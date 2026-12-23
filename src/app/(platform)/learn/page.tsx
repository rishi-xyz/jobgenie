import { getLearningOverview } from "@/actions/learning";
import { PageHeader } from "@/components/globals/page-header";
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
    <div className="space-y-6">
      <PageHeader
        title="Learn"
        description="The skills your matched postings ask for, and what to read to close the gaps."
      />

      <div className="grid items-start gap-6 xl:grid-cols-5">
        <div className="space-y-6 xl:col-span-3">
          <SkillRadar radar={radar} />
          <LearningPlanCard plan={plan} progress={progress} radar={radar} />
        </div>

        <div className="xl:col-span-2">
          <IndustryDigest updates={updates} industry={industry} />
        </div>
      </div>
    </div>
  );
}
