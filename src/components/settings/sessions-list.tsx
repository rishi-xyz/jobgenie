"use client";

import { Loader2, LogOut, Monitor, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { revokeOtherSessions, revokeSession, type SessionSummary } from "@/actions/account";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * Turns a raw User-Agent into something a person can recognise.
 *
 * Deliberately crude: the point is only "is this the laptop or the phone I
 * remember signing in on", so a short browser + OS guess beats a UA parsing
 * dependency. Unknown agents fall back to the raw string, truncated.
 */
function describeAgent(userAgent: string | null): { label: string; mobile: boolean } {
  if (!userAgent) return { label: "Unknown device", mobile: false };

  const mobile = /Mobile|Android|iPhone|iPad/i.test(userAgent);

  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /OPR\/|Opera/.test(userAgent)
      ? "Opera"
      : /Chrome\//.test(userAgent)
        ? "Chrome"
        : /Safari\//.test(userAgent)
          ? "Safari"
          : /Firefox\//.test(userAgent)
            ? "Firefox"
            : null;

  const os = /Windows/.test(userAgent)
    ? "Windows"
    : /Mac OS X|Macintosh/.test(userAgent)
      ? "macOS"
      : /Android/.test(userAgent)
        ? "Android"
        : /iPhone|iPad|iOS/.test(userAgent)
          ? "iOS"
          : /Linux/.test(userAgent)
            ? "Linux"
            : null;

  if (!browser && !os) {
    return { label: userAgent.slice(0, 48), mobile };
  }

  return { label: [browser, os].filter(Boolean).join(" on "), mobile };
}

const formatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function SessionsList({ sessions }: { sessions: SessionSummary[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [busyToken, setBusyToken] = useState<string | null>(null);

  const onRevoke = async (token: string) => {
    setBusyToken(token);
    try {
      await revokeSession(token);
      toast.success("Session signed out");
      startTransition(() => router.refresh());
    } catch {
      toast.error("Could not sign out that session");
    } finally {
      setBusyToken(null);
    }
  };

  const onRevokeOthers = async () => {
    setBusyToken("__others__");
    try {
      await revokeOtherSessions();
      toast.success("Signed out everywhere else");
      startTransition(() => router.refresh());
    } catch {
      toast.error("Could not sign out the other sessions");
    } finally {
      setBusyToken(null);
    }
  };

  const others = sessions.filter((session) => !session.current).length;

  return (
    <div className="space-y-4">
      <ul className="divide-y rounded-lg border">
        {sessions.map((session) => {
          const { label, mobile } = describeAgent(session.userAgent);
          const DeviceIcon = mobile ? Smartphone : Monitor;
          const busy = busyToken === session.token;

          return (
            <li key={session.id} className="flex items-center gap-4 p-4">
              <DeviceIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium">{label}</span>
                  {session.current ? <Badge variant="secondary">This device</Badge> : null}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Signed in {formatter.format(session.createdAt)}
                  {session.ipAddress ? ` from ${session.ipAddress}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  Expires {formatter.format(session.expiresAt)}
                </p>
              </div>

              {session.current ? null : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || isPending}
                  onClick={() => onRevoke(session.token)}
                >
                  {busy ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogOut className="size-4" aria-hidden="true" />
                  )}
                  Sign out
                </Button>
              )}
            </li>
          );
        })}
      </ul>

      {others > 0 ? (
        <Button
          variant="outline"
          disabled={busyToken !== null || isPending}
          onClick={onRevokeOthers}
        >
          {busyToken === "__others__" ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : null}
          Sign out of {others} other {others === 1 ? "session" : "sessions"}
        </Button>
      ) : null}
    </div>
  );
}
