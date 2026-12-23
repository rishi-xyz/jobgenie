import { PageHeader } from "@/components/globals/page-header";
import Quiz from "@/components/interview/quiz";
import { requireUser } from "@/server/auth/require-user";

export default async function MockInterviewPage() {
  // There was no check here at all: anyone past the proxy's cookie-presence
  // test, a forged cookie included, got the quiz UI. The action refused them,
  // so nothing leaked, but the page should not render for them either.
  await requireUser("/interview/mock");

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        back={{ href: "/interview", label: "Interview prep" }}
        title="Quiz"
        description="Ten multiple-choice questions on your field, with an explanation for each."
      />
      <Quiz />
    </div>
  );
}
