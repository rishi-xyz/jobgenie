import { Settings, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { Logo } from "@/components/globals/logo";
import { QuotaPill, QuotaPillSkeleton } from "@/components/globals/quota-pill";
import { SignOutMenuItem } from "@/components/globals/sign-out-menu-item";
import { ThemeSwitcher } from "@/components/globals/themeSwitcher";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getCurrentUser } from "@/server/auth/require-user";

/**
 * The bar above every signed-in page: today's AI allowance, the theme and the
 * account. Where to go lives in the sidebar and, on a phone, the tab bar.
 */
export default async function Header() {
  // cache()d in require-user, so this costs no extra query on a page that has
  // already called requireUser().
  const user = await getCurrentUser();

  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur-sm">
      <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6 lg:justify-end lg:px-8">
        {/* On large screens the sidebar carries the logo. */}
        <Link href="/" className="lg:hidden">
          <Logo />
        </Link>

        <div className="flex items-center gap-2">
          {/* Suspense so the shell does not wait on the quota query: the rest
              of the header has everything it needs from the cached session. */}
          {user ? (
            <Suspense fallback={<QuotaPillSkeleton />}>
              <QuotaPill userId={user.id} />
            </Suspense>
          ) : null}

          <ThemeSwitcher />

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="size-10 rounded-full p-0 has-[>svg]:px-0"
                  aria-label="Account menu"
                >
                  <span className="flex size-8 items-center justify-center rounded-full border bg-muted text-sm font-medium">
                    {(user.name || user.email).charAt(0).toUpperCase()}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <span className="block truncate text-sm font-medium">{user.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/settings/profile" className="flex items-center gap-2">
                    <UserRound className="size-4" aria-hidden="true" />
                    Profile
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/settings/account" className="flex items-center gap-2">
                    <Settings className="size-4" aria-hidden="true" />
                    Account settings
                  </Link>
                </DropdownMenuItem>
                {user.role === "admin" ? (
                  <DropdownMenuItem asChild>
                    <Link href="/admin" className="flex items-center gap-2">
                      <ShieldCheck className="size-4" aria-hidden="true" />
                      Admin
                    </Link>
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                {/* Was a <Link href="/sign-out"> to a dedicated page. */}
                <SignOutMenuItem />
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button asChild variant="outline">
              <Link href="/sign-in">Sign in</Link>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
