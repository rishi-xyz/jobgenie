"use client";

import { useState } from "react";

import LiveReport from "@/components/interview/live-report";
import LiveSession from "@/components/interview/live-session";
import LiveSetup from "@/components/interview/live-setup";
import type { InterviewSessionView } from "@/server/interview/session";

/**
 * The spoken interview's one client boundary.
 *
 * Setup, session and debrief are three views of one piece of state, so they
 * share a parent that owns it rather than each re-reading the session from the
 * server. A session arrives from the page when one was already in progress,
 * which is what makes a reload mid-interview continue rather than restart —
 * the transcript lives in the database, not in this component.
 */
export default function LiveInterview({
  initialSession,
  defaultRole,
  jobId,
  jobTitle,
}: {
  initialSession: InterviewSessionView | null;
  defaultRole?: string;
  jobId?: string | null;
  jobTitle?: string | null;
}) {
  const [session, setSession] = useState<InterviewSessionView | null>(initialSession);

  if (!session || session.status === "ABANDONED") {
    return (
      <LiveSetup
        defaultRole={defaultRole}
        jobId={jobId}
        jobTitle={jobTitle}
        onStarted={setSession}
      />
    );
  }

  if (session.status === "COMPLETED") {
    return <LiveReport session={session} onRestart={() => setSession(null)} />;
  }

  return (
    <LiveSession
      // Keyed by session id so starting a second interview remounts the
      // machine rather than leaving the previous session's turns in state.
      key={session.id}
      session={session}
      onUpdated={setSession}
      onFinished={setSession}
    />
  );
}
