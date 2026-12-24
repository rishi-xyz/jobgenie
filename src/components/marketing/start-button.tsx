import Link from "next/link";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";

/** The page's one call to act. Someone signed in already has an account. */
export function StartButton({
  signedIn,
  ...props
}: { signedIn: boolean } & Omit<ComponentProps<typeof Button>, "asChild" | "children">) {
  return (
    <Button asChild size="lg" {...props}>
      {signedIn ? (
        <Link href="/dashboard">Go to your dashboard</Link>
      ) : (
        <Link href="/sign-in?mode=sign-up">Create a free account</Link>
      )}
    </Button>
  );
}
