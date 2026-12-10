import { notFound } from "next/navigation";

import { getResumeById } from "@/actions/resume";
import ResumeBuilder from "@/components/resume/resume-builder";
import { requireUser } from "@/server/auth/require-user";

export const dynamic = "force-dynamic";

export default async function ResumeEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const user = await requireUser(`/resume/${id}`);
  const resume = await getResumeById(id);
  if (!resume) notFound();

  return (
    <div className="container mx-auto py-6">
      <ResumeBuilder
        resumeId={resume.id}
        resumeTitle={resume.title}
        initialContent={resume.content}
        user={user}
      />
    </div>
  );
}
