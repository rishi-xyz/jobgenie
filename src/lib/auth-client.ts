"use client";

import { createAuthClient } from "better-auth/react";

/**
 * Browser-side auth client. baseURL is omitted deliberately: client and server
 * share an origin, so Better Auth infers it and the same build works in dev,
 * preview and production without an env var.
 */
export const authClient = createAuthClient();

export const { signIn, signUp, signOut, useSession } = authClient;
