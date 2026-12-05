"use client";

import { Loader2, LogOut } from "lucide-react";
import { useTransition } from "react";

import { signOutAction } from "@/actions/account";
import { Button } from "@/components/ui/button";

/**
 * Replaces the standalone /sign-out page, which was an entire route whose only
 * content was this button.
 *
 * The action runs on the server and clears the cookie there — that is what
 * `nextCookies()` being last in the Better Auth plugin list buys — then
 * redirects, so there is no client-side router push to race with it.
 */
export function SignOutButton({
  variant = "outline",
  className,
}: {
  variant?: "outline" | "ghost" | "destructive";
  className?: string;
}) {
  const [isPending, startTransition] = useTransition();

  return (
    <Button
      variant={variant}
      className={className}
      disabled={isPending}
      onClick={() => startTransition(() => void signOutAction())}
    >
      {isPending ? (
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      ) : (
        <LogOut className="size-4" aria-hidden="true" />
      )}
      Sign out
    </Button>
  );
}
