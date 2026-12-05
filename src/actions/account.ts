"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { requireUserForAction } from "@/server/auth/require-user";

/**
 * Session and linked-account management for /settings/account.
 *
 * All of this is new: the old NextAuth setup had no adapter, so sessions were
 * stateless JWTs that could not be listed or revoked at all. Signing out on a
 * lost laptop was impossible. Better Auth stores sessions in Postgres, so they
 * can be enumerated and killed individually.
 */

export type SessionSummary = {
  id: string;
  /** Opaque; the only handle revokeSession accepts. Not shown in the UI. */
  token: string;
  createdAt: Date;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  /** True for the browser making this request. */
  current: boolean;
};

export async function listSessions(): Promise<SessionSummary[]> {
  await requireUserForAction();
  const requestHeaders = await headers();

  const [sessions, active] = await Promise.all([
    auth.api.listSessions({ headers: requestHeaders }),
    auth.api.getSession({ headers: requestHeaders }),
  ]);

  return (
    sessions
      .map((session) => ({
        id: session.id,
        token: session.token,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        ipAddress: session.ipAddress ?? null,
        userAgent: session.userAgent ?? null,
        current: session.token === active?.session.token,
      }))
      // Current session first, then newest.
      .sort((a, b) =>
        a.current === b.current
          ? b.createdAt.getTime() - a.createdAt.getTime()
          : a.current
            ? -1
            : 1,
      )
  );
}

/**
 * Revokes one session by token.
 *
 * Better Auth scopes this to the caller's own sessions, so a token belonging
 * to another user is rejected server-side rather than trusted from the client.
 */
export async function revokeSession(token: string) {
  await requireUserForAction();

  await auth.api.revokeSession({
    headers: await headers(),
    body: { token },
  });

  revalidatePath("/settings/account");
  return { success: true };
}

/** Signs out everywhere except this browser. */
export async function revokeOtherSessions() {
  await requireUserForAction();

  await auth.api.revokeOtherSessions({ headers: await headers() });

  revalidatePath("/settings/account");
  return { success: true };
}

export type LinkedAccount = {
  id: string;
  provider: string;
  createdAt: Date | null;
};

/**
 * The OAuth identities attached to this user. Two rows here for one user is
 * `accountLinking` working: the old design keyed users by email, so Google and
 * GitHub on one address silently became the same login with no record of which
 * provider had been used.
 */
export async function listLinkedAccounts(): Promise<LinkedAccount[]> {
  await requireUserForAction();

  const accounts = await auth.api.listUserAccounts({ headers: await headers() });

  return accounts.map((account) => ({
    id: account.id,
    provider: account.providerId,
    createdAt: account.createdAt ?? null,
  }));
}

/**
 * Signs out and returns home.
 *
 * This is why `nextCookies()` is last in the plugin list: it lets a server
 * action clear the session cookie. It replaces the standalone /sign-out page,
 * which was a whole route whose only content was one button.
 */
export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/");
}
