import type { Metadata } from "next";

import { listSessions } from "@/actions/account";
import { SignOutButton } from "@/components/settings/sign-out-button";
import { SessionsList } from "@/components/settings/sessions-list";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/server/auth/require-user";

export const metadata: Metadata = {
  title: "Account settings | JobGenie",
};

// Sessions are revoked from this page, so a cached render would show stale
// rows immediately after the revoke.
export const dynamic = "force-dynamic";

export default async function AccountSettingsPage() {
  const user = await requireUser("/settings/account");
  const sessions = await listSessions();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold">Account</h2>
        <p className="text-sm text-muted-foreground">Your details, and where you are signed in.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Your details</CardTitle>
          <CardDescription>
            These come from when you signed up and cannot be edited here.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex items-center gap-4">
          <div
            aria-hidden="true"
            className="flex size-10 items-center justify-center rounded-full border bg-muted text-sm font-medium"
          >
            {(user.name || user.email).charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="truncate font-medium">{user.name}</p>
            <p className="truncate text-sm text-muted-foreground">{user.email}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Signed-in devices</CardTitle>
          <CardDescription>
            Every device signed in to your account. After you sign one out, it can take up to five
            minutes to stop working there.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SessionsList sessions={sessions} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sign out</CardTitle>
          <CardDescription>Signs out this device only.</CardDescription>
        </CardHeader>
        <CardContent>
          <SignOutButton />
        </CardContent>
      </Card>
    </div>
  );
}
