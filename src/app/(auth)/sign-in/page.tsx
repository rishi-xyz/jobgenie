import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { SignInForm } from "@/components/auth/sign-in-form";
import { Logo } from "@/components/globals/logo";
import { MatchExample } from "@/components/marketing/match-example";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Sign in | JobGenie",
};

export default function SignInPage() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <main className="flex flex-col px-6 py-8 sm:px-10">
        <Link
          href="/"
          className="w-fit rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Logo />
        </Link>
        <div className="flex flex-1 items-center justify-center py-10">
          <Suspense
            fallback={
              <div className="w-full max-w-sm space-y-4">
                <Skeleton className="h-9 w-56" />
                <Skeleton className="h-40 w-full" />
                <Skeleton className="h-11 w-full" />
              </div>
            }
          >
            <SignInForm />
          </Suspense>
        </div>
      </main>

      {/* The product itself rather than a stock picture. Hidden on small
          screens, where it would push the form off the page. */}
      <aside
        aria-label="An example match"
        className="hidden items-center justify-center bg-field p-10 lg:flex"
      >
        <div className="w-full max-w-lg">
          <MatchExample stacked />
        </div>
      </aside>
    </div>
  );
}
