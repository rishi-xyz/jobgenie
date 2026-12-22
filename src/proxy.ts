import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

import { buildCsp, createNonce } from "@/lib/csp";

/**
 * Next.js 16 renamed middleware.ts to proxy.ts. This is the first such file in
 * the project: there was no middleware at all, so every protected route was
 * guarded only by whatever its server actions happened to check.
 *
 * It does two things.
 *
 * **A sign-in redirect.** IMPORTANT: this is a UX redirect, not the security
 * boundary. It only checks that a session cookie is PRESENT, which anyone can
 * forge. Better Auth's own docs are explicit about that. The real check is
 * requireUser() in src/server/auth/require-user.ts, which validates the session
 * against the database on every protected page and action. This exists so that
 * a signed-out visitor gets a clean redirect instead of a flash of app shell.
 *
 * **The Content-Security-Policy (task 2.3).** A fresh nonce per request, set
 * on the request (where Next.js reads it to stamp its own scripts, and the root
 * layout reads it for next-themes) and on the response (where the browser
 * enforces it). See src/lib/csp.ts for what the policy allows and why.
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
  const isProtected = PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (isProtected && !getSessionCookie(request)) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = `?callbackUrl=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }

  const nonce = createNonce();
  const csp = buildCsp(nonce, { dev: process.env.NODE_ENV === "development" });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // Pages only. API routes answer JSON, so there is no document to protect,
    // and none of them is in PROTECTED; static assets need no nonce either.
    "/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
