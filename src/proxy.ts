import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Next.js 16 renamed middleware.ts to proxy.ts. This is the first such file in
 * the project: there was no middleware at all, so every protected route was
 * guarded only by whatever its server actions happened to check.
 *
 * IMPORTANT: this is a UX redirect, not the security boundary. It only checks
 * that a session cookie is PRESENT, which anyone can forge. Better Auth's own
 * docs are explicit about that. The real check is requireUser() in
 * src/server/auth/require-user.ts, which validates the session against the
 * database on every protected page and action. This exists so that a signed-out
 * visitor gets a clean redirect instead of a flash of app shell.
 */
const PROTECTED = [
  "/dashboard",
  "/onboarding",
  "/jobs",
  "/applications",
  "/resume",
  "/ai-cover-letter",
  "/interview",
  "/learn",
  "/insights",
  "/chat",
  "/settings",
  "/admin",
];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }

  if (getSessionCookie(request)) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = "/sign-in";
  url.search = `?callbackUrl=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    // Everything except Next internals, the auth endpoints and static files.
    "/((?!api/auth|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
