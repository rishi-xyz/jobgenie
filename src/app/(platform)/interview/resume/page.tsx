import { KeyRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/globals/empty-state";
import { PageHeader } from "@/components/globals/page-header";
import LiveSetup from "@/components/interview/live-setup";
import { Button } from "@/components/ui/button";
import { hasOwnKey } from "@/server/ai/keys";
import { requireOnboardedUser } from "@/server/auth/require-user";
import { activeSession } from "@/server/interview/session";

export const metadata: Metadata = {
  title: "Interview from your resume | JobGenie",
  description: "A mock interview about what your resume says you have done.",
};

export const dynamic = "force-dynamic";

export default async function ResumeInterviewPage() {
  const user = await requireOnboardedUser("/interview/resume");
  const [ownKey, session] = await Promise.all([hasOwnKey(user.id), activeSession(user.id)]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        back={{ href: "/interview", label: "Interview prep" }}
        title="Interview from your resume"
        description="Be asked about your own projects and claims, the way a real interviewer would."
      />

      {ownKey ? (
        <>
          {session ? (
            <p className="rounded-xl border border-warning/50 bg-warning/5 p-4 text-sm">
              You have an interview for {session.role} in progress. Starting this one ends it.{" "}
              <Link href="/interview/live" className="font-medium underline underline-offset-4">
                Continue it instead
              </Link>
            </p>
          ) : null}
          <LiveSetup fromResume defaultRole={user.profile?.targetRoles[0] ?? ""} />
        </>
      ) : (
        <EmptyState
          icon={KeyRound}
          title="This one needs your own API key"
          description="Reading a whole resume and asking about it uses far more tokens than the shared daily allowance is meant for. OpenRouter gives out keys for free."
          action={
            <Button asChild>
              <Link href="/settings/models">Add an API key</Link>
            </Button>
          }
        />
      )}
    </div>
  );
}
