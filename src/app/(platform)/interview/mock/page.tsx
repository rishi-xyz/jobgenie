import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import Quiz from "@/components/interview/quiz";
import { requireUser } from "@/server/auth/require-user";

export default async function MockInterviewPage() {
  // There was no check here at all: anyone past the proxy's cookie-presence
  // test, a forged cookie included, got the quiz UI. The action refused them,
  // so nothing leaked, but the page should not render for them either.
  await requireUser("/interview/mock");

  return (
    <div className="container mx-auto space-y-4 py-6">
      <div className="mx-2 flex flex-col space-y-2">
        <Link href="/interview">
          <Button variant="link" className="gap-2 pl-0">
            <ArrowLeft className="h-4 w-4" />
            Back to Interview Preparation
          </Button>
        </Link>

        <div>
          <h1 className="gradient-title text-6xl font-bold">Mock Interview</h1>
          <p className="text-muted-foreground">
            Test your knowledge with industry-specific questions
          </p>
        </div>
      </div>

      <Quiz />
    </div>
  );
}
