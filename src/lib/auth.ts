import { prismaAdapter } from "@better-auth/prisma-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";

import { env } from "@/env";
import { client } from "@/lib/prisma";

/**
 * Better Auth server instance.
 *
 * Replaces the NextAuth v4 setup, which had no adapter and no callbacks. Three
 * consequences of that old design are fixed here:
 *
 *  - Users were keyed by `authUserId = email`, so a changed OAuth email
 *    orphaned the row and Google + GitHub on one address silently shared it.
 *    Real Account rows plus `accountLinking` handle this properly now.
 *  - `session.user.id` did not exist, because no callbacks shaped the session.
 *  - There was no rate limiting of any kind on the auth endpoints.
 */
export const auth = betterAuth({
  database: prismaAdapter(client, {
    provider: "postgresql",
    transaction: true,
  }),

  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,

  account: {
    accountLinking: {
      // Both providers verify email addresses, so linking on a matching email
      // is safe and is what users expect.
      enabled: true,
      trustedProviders: ["google", "github"],
    },
  },

  socialProviders: {
    google: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    },
    github: {
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    cookieCache: {
      // Avoids a database round trip on every request. The trade-off is that a
      // revoked session can stay valid on other devices for up to this long.
      enabled: true,
      maxAge: 5 * 60,
    },
  },

  user: {
    additionalFields: {
      role: {
        type: ["user", "admin"],
        required: false,
        defaultValue: "user",
        // Server-owned: never settable from a sign-up payload.
        input: false,
      },
      dailyTokenLimitOverride: {
        type: "number",
        required: false,
        input: false,
      },
    },
  },

  rateLimit: {
    // Off in development by default; enabled explicitly so local testing
    // exercises the same path as production.
    enabled: true,
    storage: "database",
    window: 10,
    max: 100,
  },

  advanced: {
    ipAddress: {
      // The limiter reads X-Forwarded-For, which clients can spoof. Populate
      // trustedProxies for the real deployment topology before relying on
      // per-IP limits.
      ipAddressHeaders: ["x-forwarded-for"],
    },
  },

  // Must be last: lets server actions (e.g. signOut) set cookies.
  plugins: [nextCookies()],
});
