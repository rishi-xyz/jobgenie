"use client";

import { LogOut } from "lucide-react";
import { useTransition } from "react";

import { signOutAction } from "@/actions/account";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

/**
 * Sign-out as a menu action.
 *
 * `onSelect` is preventDefault-ed so the menu does not close out from under
 * the pending state before the server action's redirect takes effect.
 */
export function SignOutMenuItem() {
  const [isPending, startTransition] = useTransition();

  return (
    <DropdownMenuItem
      disabled={isPending}
      onSelect={(event) => {
        event.preventDefault();
        startTransition(() => void signOutAction());
      }}
      className="flex items-center gap-2"
    >
      <LogOut className="h-4 w-4" aria-hidden="true" />
      {isPending ? "Signing out..." : "Sign out"}
    </DropdownMenuItem>
  );
}
