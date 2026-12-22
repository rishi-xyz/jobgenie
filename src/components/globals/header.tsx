import {
  BrainCircuit,
  Briefcase,
  ChevronDown,
  ClipboardList,
  FileText,
  GraduationCap,
  LayoutDashboard,
  Lightbulb,
  PenBox,
  Settings,
  ShieldCheck,
  StarsIcon,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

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

export default async function Header() {
  // cache()d in require-user, so this costs no extra query on a page that has
  // already called requireUser().
  const user = await getCurrentUser();

  return (
    <header className="fixed top-0 z-50 w-full border-b bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/60">
      <nav className="container mx-auto flex h-16 items-center justify-between px-4">
        <Link href="/" className="flex items-center space-x-2">
          <BrainCircuit className="h-8 w-8 text-primary" aria-hidden="true" />
          <span className="bg-gradient-to-r from-brand to-brand-2 bg-clip-text text-2xl font-bold text-transparent">
            JobGenie
          </span>
        </Link>

        <div className="flex items-center space-x-2 md:space-x-4">
          <Link href="/jobs">
            <Button variant="outline" className="hidden items-center gap-2 md:inline-flex">
              <Briefcase className="h-4 w-4" aria-hidden="true" />
              Jobs
            </Button>
            <Button variant="ghost" className="h-10 w-10 p-0 md:hidden" aria-label="Jobs">
              <Briefcase className="h-4 w-4" aria-hidden="true" />
            </Button>
          </Link>

          <Link href="/dashboard">
            <Button variant="outline" className="hidden items-center gap-2 md:inline-flex">
              <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
              Industry Insights
            </Button>
            <Button
              variant="ghost"
              className="h-10 w-10 p-0 md:hidden"
              aria-label="Industry insights"
            >
              <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
            </Button>
          </Link>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="flex items-center gap-2">
                <StarsIcon className="h-4 w-4" aria-hidden="true" />
                <span className="hidden md:block">Growth Tools</span>
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem asChild>
                <Link href="/applications" className="flex items-center gap-2">
                  <ClipboardList className="h-4 w-4" aria-hidden="true" />
                  Applications
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/resume" className="flex items-center gap-2">
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  Build Resume
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/ai-cover-letter" className="flex items-center gap-2">
                  <PenBox className="h-4 w-4" aria-hidden="true" />
                  Cover Letter
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/interview" className="flex items-center gap-2">
                  <GraduationCap className="h-4 w-4" aria-hidden="true" />
                  Interview Prep
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/learn" className="flex items-center gap-2">
                  <Lightbulb className="h-4 w-4" aria-hidden="true" />
                  Learn
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Suspense so the shell does not wait on the quota query: the rest
              of the header has everything it needs from the cached session. */}
          {user ? (
            <Suspense fallback={<QuotaPillSkeleton />}>
              <QuotaPill userId={user.id} />
            </Suspense>
          ) : null}

          {/* The theme switcher existed only on the marketing page, so the app
              itself was stuck on whatever the default was. */}
          <ThemeSwitcher />

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-10 w-10 rounded-full p-0"
                  aria-label="Account menu"
                >
                  {user.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={user.image}
                      alt=""
                      width={32}
                      height={32}
                      className="size-8 rounded-full border object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="flex size-8 items-center justify-center rounded-full border bg-muted text-sm font-medium">
                      {(user.name || user.email).charAt(0).toUpperCase()}
                    </span>
                  )}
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
                    <UserRound className="h-4 w-4" aria-hidden="true" />
                    Profile
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/settings/account" className="flex items-center gap-2">
                    <Settings className="h-4 w-4" aria-hidden="true" />
                    Account settings
                  </Link>
                </DropdownMenuItem>
                {user.role === "admin" ? (
                  <DropdownMenuItem asChild>
                    <Link href="/admin" className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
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
            <Link href="/sign-in">
              <Button variant="outline">Sign in</Button>
            </Link>
          )}
        </div>
      </nav>
    </header>
  );
}
