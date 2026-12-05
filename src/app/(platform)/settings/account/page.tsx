import type { Metadata } from "next";

import { listLinkedAccounts, listSessions } from "@/actions/account";
import { SignOutButton } from "@/components/settings/sign-out-button";
import { SessionsList } from "@/components/settings/sessions-list";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/server/auth/require-user";

export const metadata: Metadata = {
  title: "Account settings | JobGenie",
};

// Sessions are revoked from this page, so a cached render would show stale
// rows immediately after the revoke.
export const dynamic = "force-dynamic";

const PROVIDER_LABELS: Record<string, string> = {
  google: "Google",
  github: "GitHub",
  credential: "Email and password",
};

export default async function AccountSettingsPage() {
  const user = await requireUser("/settings/account");
  const [sessions, accounts] = await Promise.all([listSessions(), listLinkedAccounts()]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Account</h2>
        <p className="text-sm text-muted-foreground">
          Your sign-in methods and every device currently signed in.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Identity</CardTitle>
          <CardDescription>
            Comes from your OAuth provider and cannot be edited here.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex items-center gap-4">
          {/* Plain <img>: next/image would need remotePatterns for every
              provider CDN, and this is a 40px avatar. */}
          {user.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={user.image}
              alt=""
              width={40}
              height={40}
              className="size-10 rounded-full border object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div
              aria-hidden="true"
              className="flex size-10 items-center justify-center rounded-full border bg-muted text-sm font-medium"
            >
              {(user.name || user.email).charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate font-medium">{user.name}</p>
            <p className="truncate text-sm text-muted-foreground">{user.email}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sign-in methods</CardTitle>
          <CardDescription>
            Signing in with a second provider on this same email address links it to this one
            account rather than creating a duplicate.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {accounts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No linked providers.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {accounts.map((account) => (
                <li key={account.id}>
                  <Badge variant="outline" className="px-3 py-1 text-sm">
                    {PROVIDER_LABELS[account.provider] ?? account.provider}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Active sessions</CardTitle>
          <CardDescription>
            Sessions live in the database, so one can be revoked without touching the others. Note
            that a revoked session can stay usable on its own device for up to five minutes, which
            is the session cookie cache window.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SessionsList sessions={sessions} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sign out</CardTitle>
          <CardDescription>Ends the session on this device only.</CardDescription>
        </CardHeader>
        <CardContent>
          <SignOutButton />
        </CardContent>
      </Card>
    </div>
  );
}
