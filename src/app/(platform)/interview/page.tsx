import { getQuizAttempts } from "@/actions/interview";
import StatsCards from "@/components/interview/stats-card";
import PerformanceChart from "@/components/interview/performance-card";
import QuizList from "@/components/interview/quiz-list";

export const dynamic = "force-dynamic";

export default async function InterviewPrepPage() {
  const assessments = await getQuizAttempts();

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <h1 className="gradient-title text-6xl font-bold">Interview Preparation</h1>
      </div>
      <div className="space-y-6">
        <StatsCards assessments={assessments} />
        <PerformanceChart assessments={assessments} />
        <QuizList assessments={assessments} />
      </div>
    </div>
  );
}
