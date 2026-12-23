import {
  BACKEND_BODY,
  BACKEND_JOB,
  BACKEND_REST,
  BACKEND_TITLE,
  scoreBackendJob,
} from "@/components/marketing/examples";
import { MatchDemo } from "@/components/marketing/match-demo";

export function MatchExample({ stacked = false }: { stacked?: boolean }) {
  const { score, reasons, missingSkills } = scoreBackendJob();

  return (
    <MatchDemo
      stacked={stacked}
      title={BACKEND_TITLE}
      company={BACKEND_JOB.company}
      body={BACKEND_BODY}
      rest={BACKEND_REST}
      score={score}
      reasons={reasons}
      missingSkills={missingSkills}
    />
  );
}
