import { getQuizAttempts } from "@/actions/interview";
import { getInterviewHistory } from "@/actions/interview-live";
import { PageHeader } from "@/components/globals/page-header";
import PerformanceChart from "@/components/interview/performance-card";
import LiveSessionsCard from "@/components/interview/live-sessions-card";
import QuizList from "@/components/interview/quiz-list";
import ResumeInterviewCard from "@/components/interview/resume-interview-card";
import { hasOwnKey } from "@/server/ai/keys";
import { requireUser } from "@/server/auth/require-user";

export const dynamic = "force-dynamic";

export default async function InterviewPrepPage() {
  // The page's own session check, redirecting. The proxy only sees that a
  // cookie exists, and the action below throws on a stale one, which used
  // to render the error screen instead of sending the visitor to sign-in.
  const user = await requireUser("/interview");
  const [assessments, interviews, ownKey] = await Promise.all([
    getQuizAttempts(),
    getInterviewHistory(),
    hasOwnKey(user.id),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Interview prep"
        description="Answer questions out loud, defend your own resume, or check what you know with a quiz."
      />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        {/* First, because it is the thing on this page that most resembles the
            interview the user is actually preparing for. */}
        <LiveSessionsCard sessions={interviews} />
        <div className="space-y-6">
          <ResumeInterviewCard ownKey={ownKey} />
          <QuizList assessments={assessments} />
        </div>
      </div>
      <PerformanceChart assessments={assessments} />
    </div>
  );
}
