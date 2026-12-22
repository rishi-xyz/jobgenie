import { getQuizAttempts } from "@/actions/interview";
import { getInterviewHistory } from "@/actions/interview-live";
import StatsCards from "@/components/interview/stats-card";
import PerformanceChart from "@/components/interview/performance-card";
import LiveSessionsCard from "@/components/interview/live-sessions-card";
import QuizList from "@/components/interview/quiz-list";
import { requireUser } from "@/server/auth/require-user";

export const dynamic = "force-dynamic";

export default async function InterviewPrepPage() {
  // The page's own session check, redirecting. The proxy only sees that a
  // cookie exists, and the action below throws on a stale one, which used
  // to render the error screen instead of sending the visitor to sign-in.
  await requireUser("/interview");
  const [assessments, interviews] = await Promise.all([getQuizAttempts(), getInterviewHistory()]);

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <h1 className="gradient-title text-6xl font-bold">Interview Preparation</h1>
      </div>
      <div className="space-y-6">
        {/* First, because it is the thing on this page that most resembles the
            interview the user is actually preparing for. */}
        <LiveSessionsCard sessions={interviews} />
        <StatsCards assessments={assessments} />
        <PerformanceChart assessments={assessments} />
        <QuizList assessments={assessments} />
      </div>
    </div>
  );
}
