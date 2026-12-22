import type { NextConfig } from "next";

/**
 * Security headers applied to every response.
 *
 * Content-Security-Policy is not here: a useful CSP for Next.js needs a fresh
 * nonce per request for its inline bootstrap scripts, so src/proxy.ts sets it
 * (policy in src/lib/csp.ts). A static header here would either break
 * hydration or be so loose as to be decorative.
 */
const securityHeaders = [
  // Opt out of MIME sniffing.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Don't leak full URLs (which can contain ids) to third parties.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // No framing: this app has no embeddable surface.
  { key: "X-Frame-Options", value: "DENY" },
  /**
   * Drop browser features the app never uses.
   *
   * `microphone=(self)` rather than `microphone=()`: the spoken interview at
   * /interview/live needs getUserMedia, and a blanket deny here is enforced by
   * the browser *before* any permission prompt — the call rejects with
   * NotAllowedError and no prompt is ever shown, which looks exactly like a
   * user who declined. `(self)` keeps it to this origin, so an embedded
   * third-party frame still cannot ask. The camera stays denied: this feature
   * is audio only, and a mock interview is not a reason to hold video.
   */
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(self), geolocation=(), payment=()",
  },
  // HSTS. Harmless on localhost (browsers ignore it for http://localhost).
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-DNS-Prefetch-Control", value: "on" },
];

const nextConfig: NextConfig = {
  // Emit a self-contained server bundle for the production Docker image (7.2).
  output: "standalone",

  // Generates types for route literals so a typo'd <Link href> fails the build.
  typedRoutes: true,

  images: {
    remotePatterns: [
      // OAuth profile pictures. The User.imageUrl column already stores these,
      // but next/image would have refused to render them: there was no
      // remotePatterns entry at all.
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      // Company logos from the job feeds are stored (Job.companyLogo) but not
      // rendered. Rendering them through next/image needs their hosts here,
      // and src/lib/csp.ts's img-src needs them too.
    ],
  },

  experimental: {
    serverActions: {
      // Resume and job-description payloads are larger than the 1MB default.
      bodySizeLimit: "4mb",
    },
  },

  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },

  /**
   * `/login` is the address people (and other apps' auth flows) guess for the
   * sign-in page. It also stops a dev-only reload loop: a browser tab left
   * open from another app on this port kept requesting
   * `/login?callbackUrl=…`, each 404 woke the dev server's HMR, and every open
   * tab of this app reloaded with it. Temporary (307), so a browser never
   * caches it if the page ever moves.
   */
  async redirects() {
    return [{ source: "/login", destination: "/sign-in", permanent: false }];
  },
};

export default nextConfig;
