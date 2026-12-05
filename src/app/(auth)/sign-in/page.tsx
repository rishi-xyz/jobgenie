"use client";

import { Loader2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { signIn } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";

type Provider = "google" | "github";

function SignInForm() {
  const searchParams = useSearchParams();
  // Honours ?callbackUrl= set by src/proxy.ts, so a signed-out visitor lands
  // back where they were headed instead of always on the dashboard.
  const callbackURL = searchParams.get("callbackUrl") ?? "/dashboard";

  const [pending, setPending] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onSignIn = async (provider: Provider) => {
    setPending(provider);
    setError(null);
    try {
      await signIn.social({ provider, callbackURL });
    } catch {
      // Previously there was no error path at all: a failed sign-in simply did
      // nothing and the button stayed idle.
      setError("Could not start sign-in. Please try again.");
      setPending(null);
    }
  };

  return (
    <div className="w-full max-w-sm animate-fade-in rounded-2xl border bg-card p-8 shadow-lg">
      <h1 className="mb-2 animate-slide-down gradient-title text-center text-3xl font-bold">
        Welcome back
      </h1>
      <p className="mb-8 text-center text-sm text-muted-foreground">
        Sign in to continue to JobGenie
      </p>

      <div className="space-y-3">
        <Button
          variant="outline"
          size="lg"
          className="w-full"
          disabled={pending !== null}
          onClick={() => onSignIn("google")}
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
          disabled={pending !== null}
          onClick={() => onSignIn("github")}
        >
          {pending === "github" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <GithubIcon className="size-4" />
          )}
          Continue with GitHub
        </Button>
      </div>

      {error ? (
        <p role="alert" className="mt-4 text-center text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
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
