import type { Route } from "next";
import { headers } from "next/headers";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { cache } from "react";

import { client } from "@/lib/prisma";

/**
 * The single authorisation boundary.
 *
 * This replaces `onAuthenticatedUser()`, which returned a status code that
 * every caller then handled differently — some redirected, some threw
 * "Unauthorized" into an unstyled error screen, and two pages checked nothing
 * at all. It also replaces the duplicated `client.user.findUnique(...)` that
 * followed each of those 14 calls: the user row is fetched once here.
 *
 * `cache()` dedupes within a single request, so a layout and three components
 * can all call this and it costs one query.
 */
export const getCurrentUser = cache(async () => {
  // Imported lazily: src/lib/auth pulls in the full Better Auth server, which
  // should not end up in a module graph that only needs the type.
  const { auth } = await import("@/lib/auth");

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;

  return client.user.findUnique({
    where: { id: session.user.id },
    include: { profile: true },
  });
});

/**
 * Whether to offer the dashboard rather than a way to sign in, on pages that
 * are open to everyone. A lookup that fails counts as signed out: the landing
 * page has to load while the database is down. Never use this to protect
 * anything; that is requireUser().
 */
export async function isSignedIn(): Promise<boolean> {
  try {
    return (await getCurrentUser()) !== null;
  } catch (error) {
    unstable_rethrow(error);
    console.warn("Could not read the session on a public page:", error);
    return false;
  }
}

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/**
 * Requires a signed-in user. Always redirects — never throws — so an
 * unauthenticated visitor lands on sign-in rather than a stack trace.
 */
export async function requireUser(callbackPath?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    // typedRoutes rejects a template-literal route, so the query string is
    // appended to a statically known path.
    const target = callbackPath
      ? (`/sign-in?callbackUrl=${encodeURIComponent(callbackPath)}` as Route)
      : ("/sign-in" as Route);
    redirect(target);
  }
  return user;
}

/** Requires a signed-in user who has completed onboarding. */
export async function requireOnboardedUser(callbackPath?: string): Promise<CurrentUser> {
  const user = await requireUser(callbackPath);
  if (!user.profile?.onboardedAt) redirect("/onboarding");
  return user;
}

/**
 * Requires an admin (task 7.2). A signed-in non-admin gets a 404, not a 403:
 * the admin surface does not confirm that it exists to someone who cannot use
 * it. `role` is server-owned (`input: false` in src/lib/auth.ts) and is set
 * only by `bun run admin`.
 */
export async function requireAdmin(callbackPath?: string): Promise<CurrentUser> {
  const user = await requireUser(callbackPath);
  if (user.role !== "admin") notFound();
  return user;
}

/**
 * For server actions, where redirecting mid-mutation is the wrong shape.
 * Throws a tagged error the action's caller can turn into a toast.
 */
export class UnauthorizedError extends Error {
  constructor() {
    super("You need to be signed in to do that.");
    this.name = "UnauthorizedError";
  }
}

export async function requireUserForAction(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  return user;
}
