"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Logo } from "@/components/globals/logo";
import { ThemeSwitcher } from "@/components/globals/themeSwitcher";
import { REASON_COLORS } from "@/components/jobs/match-score";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { href: "#how", label: "How it works" },
  { href: "#score", label: "Scoring" },
  { href: "#what-it-does", label: "What it does" },
  { href: "#cost", label: "What it costs" },
  { href: "#questions", label: "Questions" },
] as const;

const LINK =
  "rounded-sm text-sm font-medium underline-offset-8 hover:underline focus-visible:ring-[3px] focus-visible:ring-field-foreground focus-visible:outline-none";

/** Someone signed in is offered their dashboard, not a way to sign in again. */
export function MarketingHeader({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <header
      className="settle supports-not-[animation-timeline:scroll()]:bg-field sticky top-0 z-40 bg-card text-foreground motion-reduce:bg-field"
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="/"
          className="rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Logo />
        </Link>

        <nav aria-label="Main" className="hidden gap-7 lg:flex">
          {SECTIONS.map(({ href, label }) => (
            <a key={href} href={href} className={LINK}>
              {label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-1 sm:gap-2">
          <ThemeSwitcher />
          {signedIn ? (
            <Button asChild>
              <Link href="/dashboard">Dashboard</Link>
            </Button>
          ) : (
            <>
              <Button
                asChild
                variant="ghost"
                className="hidden hover:bg-field-foreground/10 hover:text-field-foreground sm:inline-flex"
              >
                <Link href="/sign-in">Log in</Link>
              </Button>
              <Button asChild>
                <Link href="/sign-in?mode=sign-up">Get started</Link>
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="hover:bg-field-foreground/10 hover:text-field-foreground lg:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((previous) => !previous)}
          >
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </Button>
        </div>
      </div>

      {open ? (
        <nav
          id="mobile-menu"
          aria-label="Main"
          className="border-t border-field-foreground/20 px-4 py-2 lg:hidden"
        >
          <ul>
            {SECTIONS.map(({ href, label }) => (
              <li key={href}>
                <a href={href} className="block py-3" onClick={() => setOpen(false)}>
                  {label}
                </a>
              </li>
            ))}
            {signedIn ? null : (
              <li className="sm:hidden">
                <Link href="/sign-in" className="block py-3">
                  Log in
                </Link>
              </li>
            )}
          </ul>
        </nav>
      ) : null}

      <ReadingBar />
    </header>
  );
}

/** A score's proportions: profile, skills, role, seniority, location, pay. */
const SHARES = ["w-[40%]", "w-1/4", "w-[10%]", "w-[10%]", "w-[10%]", "w-[5%]"];

/** Fills up like a score as the page is read. Absent where it cannot move. */
function ReadingBar() {
  return (
    <div
      aria-hidden="true"
      className="read absolute inset-x-0 top-full hidden h-1 motion-safe:supports-[animation-timeline:scroll()]:flex"
    >
      {Object.values(REASON_COLORS).map((color, index) => (
        <span key={color} className={cn(color, SHARES[index])} />
      ))}
    </div>
  );
}
