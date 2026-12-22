/**
 * The Content-Security-Policy (task 2.3).
 *
 * Built per request in src/proxy.ts, because the useful part is a fresh nonce:
 * Next.js reads it back out of the request's CSP header and stamps it on its
 * own bootstrap scripts, and the root layout hands it to next-themes for the
 * one inline script the app adds itself. A script without the nonce — an
 * injected <script>, an inline handler, a `javascript:` URL — does not run.
 *
 * Each source below is here because something in the app needs it:
 *
 *  - script-src: the nonce, plus 'strict-dynamic' so the chunks Next loads from
 *    a nonced script are trusted transitively. 'self' is ignored by browsers
 *    that understand 'strict-dynamic' and is kept for the ones that do not.
 *    'unsafe-eval' in development only: React uses eval there to rebuild
 *    server error stacks, and production needs none.
 *  - style-src: 'unsafe-inline', knowingly. Radix positions every popover,
 *    tooltip and dropdown with inline style attributes, and Sonner and
 *    recharts do the same; a nonce cannot cover a style attribute, so a strict
 *    style-src would break the UI. Style injection is a far weaker foothold
 *    than script, which is what this policy locks down.
 *  - img-src: OAuth avatars, rendered as plain <img> from the providers.
 *  - media-src blob: the spoken interview plays its synthesised questions from
 *    a blob URL.
 *  - frame-ancestors 'none': the modern form of X-Frame-Options: DENY, which
 *    next.config.ts still sends for older browsers.
 *
 * Not included: `upgrade-insecure-requests`. Everything is same-origin and
 * relative, HSTS already holds the production origin to https, and the
 * directive would upgrade a plain-http local or container run's own requests
 * into failures.
 */

export type CspOptions = {
  /** Development adds 'unsafe-eval' for React's dev tooling. */
  dev?: boolean;
};

export function buildCsp(nonce: string, { dev = false }: CspOptions = {}): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(dev ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": [
      "'self'",
      "data:",
      "blob:",
      "https://*.googleusercontent.com",
      "https://avatars.githubusercontent.com",
    ],
    "font-src": ["'self'"],
    "media-src": ["'self'", "blob:"],
    "connect-src": ["'self'"],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };

  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

/** 128 random bits, base64. Unguessable, and fresh for every request. */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}
