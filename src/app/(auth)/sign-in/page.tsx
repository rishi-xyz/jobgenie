"use client";

import { Loader2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";

import { signIn, signUp } from "@/lib/auth-client";
import { safeCallbackPath } from "@/lib/callback-url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Provider = "google" | "github";
type Mode = "sign-in" | "sign-up";
type Pending = Provider | "email" | null;

const MIN_PASSWORD = 10;

/**
 * What an OAuth failure, which Better Auth sends back here as ?error=…, means
 * to the person who just tried it. Unlisted codes get the generic line.
 */
const OAUTH_ERRORS: Record<string, string> = {
  account_not_linked:
    "This email already has a password account. Sign in with your email and password below.",
  access_denied: "Sign-in was cancelled.",
};

function SignInForm() {
  const searchParams = useSearchParams();
  // Honours ?callbackUrl= set by src/proxy.ts, so a signed-out visitor lands
  // back where they were headed, but only ever on a page of this site.
  const callbackURL = safeCallbackPath(searchParams.get("callbackUrl"));
  const oauthError = searchParams.get("error");

  const [mode, setMode] = useState<Mode>("sign-in");
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState<string | null>(
    oauthError ? (OAUTH_ERRORS[oauthError] ?? "Sign-in failed. Please try again.") : null,
  );

  const onSocial = async (provider: Provider) => {
    setPending(provider);
    setError(null);
    try {
      await signIn.social({ provider, callbackURL, errorCallbackURL: "/sign-in" });
    } catch {
      setError("Could not start sign-in. Please try again.");
      setPending(null);
    }
  };

  const onEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const name = String(form.get("name") ?? "").trim();

    setPending("email");
    setError(null);

    const { error: authError } =
      mode === "sign-up"
        ? await signUp.email({ name: name || email.split("@")[0], email, password })
        : await signIn.email({ email, password });

    if (authError) {
      setError(describeEmailError(authError, mode));
      setPending(null);
      return;
    }

    // A full load rather than router.push: the server components on the far
    // side must see the session cookie that was just set.
    window.location.assign(callbackURL);
  };

  const busy = pending !== null;

  return (
    <div className="w-full max-w-sm animate-fade-in rounded-2xl border bg-card p-8 shadow-lg">
      <h1 className="mb-2 animate-slide-down gradient-title text-center text-3xl font-bold">
        {mode === "sign-in" ? "Welcome back" : "Create your account"}
      </h1>
      <p className="mb-8 text-center text-sm text-muted-foreground">
        {mode === "sign-in" ? "Sign in to continue to JobGenie" : "Start using JobGenie"}
      </p>

      <div className="space-y-3">
        <Button
          variant="outline"
          size="lg"
          className="w-full"
          disabled={busy}
          onClick={() => onSocial("google")}
        >
          {pending === "google" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <GoogleIcon className="size-4" />
          )}
          Continue with Google
        </Button>

        <Button
          variant="outline"
          size="lg"
          className="w-full"
          disabled={busy}
          onClick={() => onSocial("github")}
        >
          {pending === "github" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <GithubIcon className="size-4" />
          )}
          Continue with GitHub
        </Button>
      </div>

      <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground uppercase">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>

      <form
        onSubmit={onEmail}
        className="space-y-4"
        aria-label={mode === "sign-in" ? "Sign in with email" : "Create an account with email"}
      >
        {mode === "sign-up" ? (
          <div className="space-y-2">
            <Label htmlFor="name">Name</Label>
            <Input id="name" name="name" autoComplete="name" maxLength={100} disabled={busy} />
          </div>
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            disabled={busy}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
            required
            minLength={mode === "sign-up" ? MIN_PASSWORD : undefined}
            maxLength={128}
            disabled={busy}
          />
          {mode === "sign-up" ? (
            <p className="text-xs text-muted-foreground">At least {MIN_PASSWORD} characters.</p>
          ) : null}
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {pending === "email" ? <Loader2 className="size-4 animate-spin" /> : null}
          {mode === "sign-in" ? "Sign in" : "Create account"}
        </Button>
      </form>

      {error ? (
        <p role="alert" className="mt-4 text-center text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {mode === "sign-in" ? "No account yet? " : "Already have an account? "}
        <button
          type="button"
          className="font-medium text-foreground underline-offset-4 hover:underline"
          disabled={busy}
          onClick={() => {
            setMode(mode === "sign-in" ? "sign-up" : "sign-in");
            setError(null);
          }}
        >
          {mode === "sign-in" ? "Create one" : "Sign in"}
        </button>
      </p>
    </div>
  );
}

/**
 * Better Auth's messages are written for developers ("Invalid email or
 * password" is fine; "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" is not), so the
 * codes that a person can act on get their own line.
 */
function describeEmailError(
  error: { code?: string; status?: number; message?: string },
  mode: Mode,
) {
  if (error.status === 429) return "Too many attempts. Wait a few seconds and try again.";
  switch (error.code) {
    // Better Auth answers the same for a wrong password, an unknown email and
    // an account that has no password (it joined with Google or GitHub), so
    // that the form cannot be used to find out who has an account. The
    // message covers all three without saying which.
    case "INVALID_EMAIL_OR_PASSWORD":
      return "That email and password do not match. If you joined with Google or GitHub, use that button above.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "An account with this email already exists. Sign in instead, or use Google or GitHub if that is how you joined.";
    case "PASSWORD_TOO_SHORT":
      return `Use at least ${MIN_PASSWORD} characters.`;
    case "PASSWORD_TOO_LONG":
      return "Use at most 128 characters.";
    case "INVALID_EMAIL":
      return "That does not look like an email address.";
  }
  return mode === "sign-in"
    ? "Could not sign in. Please try again."
    : "Could not create the account. Please try again.";
}

/**
 * Brand marks are inlined because lucide-react v1 removed every brand icon
 * (there is no longer a `Github` export). Inlining also means the real Google
 * colours, rather than the previous plain red button.
 */
function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.08-1.92 3.27-4.74 3.27-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.05l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
      />
    </svg>
  );
}

function GithubIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5A11.5 11.5 0 0 0 .5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.55v-1.94c-3.2.7-3.88-1.54-3.88-1.54-.53-1.34-1.3-1.7-1.3-1.7-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.04 1.78 2.73 1.27 3.4.97.1-.75.4-1.27.73-1.56-2.56-.29-5.25-1.28-5.25-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.03 11.03 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.12 3.05.74.81 1.18 1.84 1.18 3.1 0 4.43-2.69 5.4-5.26 5.69.41.36.78 1.06.78 2.14v3.17c0 .3.2.66.8.55A11.5 11.5 0 0 0 23.5 12A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

export default function SignInPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-6">
      <Suspense
        fallback={<div className="h-80 w-full max-w-sm animate-pulse rounded-2xl border" />}
      >
        <SignInForm />
      </Suspense>
    </div>
  );
}
