"use client";

import { KeyRound, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/settings/profile", label: "Profile", icon: UserRound },
  { href: "/settings/account", label: "Account", icon: ShieldCheck },
  { href: "/settings/models", label: "AI usage and keys", icon: KeyRound },
] as const;

/** A row on small screens, a column beside the form on large ones. */
export function SettingsNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Settings sections" className="lg:sticky lg:top-20">
      <ul className="flex gap-1 overflow-x-auto border-b lg:flex-col lg:border-b-0">
        {LINKS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href;
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 px-3 py-2.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset max-lg:border-b-2 lg:rounded-lg",
                  active
                    ? "border-primary font-medium text-foreground lg:bg-accent"
                    : "border-transparent text-muted-foreground hover:text-foreground lg:hover:bg-accent/50",
                )}
              >
                <Icon className="size-4 shrink-0 max-sm:hidden" aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
