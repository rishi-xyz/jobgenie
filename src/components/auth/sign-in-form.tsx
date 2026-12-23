"use client";

import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

import { signIn, signUp } from "@/lib/auth-client";
import { safeCallbackPath } from "@/lib/callback-url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Mode = "sign-in" | "sign-up";

const MIN_PASSWORD = 10;

export function SignInForm() {
  const searchParams = useSearchParams();
  // Honours ?callbackUrl= set by src/proxy.ts, so a signed-out visitor lands
  // back where they were headed, but only ever on a page of this site.
  const callbackURL = safeCallbackPath(searchParams.get("callbackUrl"));

  const [mode, setMode] = useState<Mode>(
    searchParams.get("mode") === "sign-up" ? "sign-up" : "sign-in",
  );
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const name = String(form.get("name") ?? "").trim();

    setPending(true);
    setError(null);

    const { error: authError } =
      mode === "sign-up"
        ? await signUp.email({ name: name || email.split("@")[0], email, password })
        : await signIn.email({ email, password });

    if (authError) {
      setError(describeEmailError(authError, mode));
      setPending(false);
      return;
    }

    // A full load rather than router.push: the server components on the far
    // side must see the session cookie that was just set.
    window.location.assign(callbackURL);
  };

  return (
    <div className="w-full max-w-sm">
      <h1 className="font-display text-3xl font-bold tracking-tight">
        {mode === "sign-in" ? "Welcome back" : "Create your account"}
      </h1>
      <p className="mt-2 mb-8 text-muted-foreground">
        {mode === "sign-in"
          ? "Sign in to see your matches and applications."
          : "Free to use, with a daily AI allowance. No card needed."}
      </p>

      <form
        onSubmit={onSubmit}
        className="space-y-4"
        aria-label={mode === "sign-in" ? "Sign in" : "Create an account"}
      >
        {mode === "sign-up" ? (
          <div className="space-y-2">
            <Label htmlFor="name">Name</Label>
            <Input id="name" name="name" autoComplete="name" maxLength={100} disabled={pending} />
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
            disabled={pending}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
              required
              minLength={mode === "sign-up" ? MIN_PASSWORD : undefined}
              maxLength={128}
              disabled={pending}
              className="pr-11"
              aria-describedby={mode === "sign-up" ? "password-hint" : undefined}
            />
            <button
              type="button"
              aria-label={showPassword ? "Hide characters" : "Show characters"}
              onClick={() => setShowPassword((shown) => !shown)}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {showPassword ? (
                <EyeOff className="size-4" aria-hidden="true" />
              ) : (
                <Eye className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>
          {mode === "sign-up" ? (
            <p id="password-hint" className="text-sm text-muted-foreground">
              At least {MIN_PASSWORD} characters.
            </p>
          ) : null}
        </div>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : null}
          {mode === "sign-in" ? "Sign in" : "Create account"}
        </Button>
      </form>

      <p className="mt-6 text-sm text-muted-foreground">
        {mode === "sign-in" ? "No account yet? " : "Already have an account? "}
        <button
          type="button"
          className="font-medium text-foreground underline-offset-4 hover:underline"
          disabled={pending}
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
    // Better Auth answers the same for a wrong password and an unknown email,
    // so that the form cannot be used to find out who has an account. The
    // message covers both without saying which.
    case "INVALID_EMAIL_OR_PASSWORD":
      return "That email and password do not match.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "An account with this email already exists. Sign in instead.";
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
