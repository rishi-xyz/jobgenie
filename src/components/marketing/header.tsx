"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Logo } from "@/components/globals/logo";
import { ThemeSwitcher } from "@/components/globals/themeSwitcher";
import { Button } from "@/components/ui/button";

const SECTIONS = [
  { href: "#score", label: "How scoring works" },
  { href: "#what-it-does", label: "What it does" },
  { href: "#cost", label: "What it costs" },
  { href: "#questions", label: "Questions" },
] as const;

const LINK =
  "rounded-sm text-sm font-medium underline-offset-8 hover:underline focus-visible:ring-[3px] focus-visible:ring-field-foreground focus-visible:outline-none";

export function MarketingHeader() {
  const [open, setOpen] = useState(false);

  return (
    <header
      className="sticky top-0 z-40 bg-field text-field-foreground"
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
          {/* The dashboard, not /sign-in: someone already signed in goes
              straight there, and everyone else is asked to sign in first. */}
          <Button
            asChild
            variant="ghost"
            className="hidden hover:bg-field-foreground/10 hover:text-field-foreground sm:inline-flex"
          >
            <Link href="/dashboard">Log in</Link>
          </Button>
          <Button asChild>
            <Link href="/sign-in?mode=sign-up">Get started</Link>
          </Button>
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
            <li className="sm:hidden">
              <Link href="/dashboard" className="block py-3">
                Log in
              </Link>
            </li>
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
