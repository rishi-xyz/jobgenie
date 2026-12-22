/**
 * Where to send someone after they sign in, from the `?callbackUrl=` that
 * src/proxy.ts puts on the sign-in link.
 *
 * Only a path on this site is accepted. The parameter is attacker-controlled
 * (anyone can send a sign-in link), so an absolute URL, a protocol-relative
 * `//host` or a `/\host` that browsers treat the same way would turn the
 * sign-in page into an open redirect. Better Auth checks OAuth callback URLs
 * against its trusted origins, but the email and password form navigates
 * itself, so the check has to happen here.
 *
 * An absolute URL is also what another app's auth flow sends (NextAuth's
 * `callbackUrl=http://localhost:3000/…`), which points at routes this app
 * does not have. Falling back to the dashboard is right for both.
 */
export const DEFAULT_CALLBACK_PATH = "/dashboard";

export function safeCallbackPath(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_CALLBACK_PATH;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return DEFAULT_CALLBACK_PATH;
  }
  // Control characters (a tab or newline inside "/\t/evil.com") are stripped
  // by URL parsers, which can turn a path back into "//evil.com".
  if (/[\u0000-\u001f\u007f]/.test(raw)) return DEFAULT_CALLBACK_PATH;
  // Signing in only to land back on the sign-in page helps nobody.
  if (raw === "/sign-in" || raw.startsWith("/sign-in?")) return DEFAULT_CALLBACK_PATH;
  return raw;
}
