"use client";

import { KeyRound, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

/**
 * Settings sections.
 *
 * `UPCOMING` exists for sections whose page does not exist yet: `typedRoutes`
 * will not accept a non-existent path as an href, so a placeholder has to be a
 * label rather than a dead link. That keeps the type honest and the shell's
 * layout stable for when the real page lands.
 */
const LINKS = [
  {
    href: "/settings/profile",
    label: "Profile",
    description: "Industry, skills, experience",
    icon: UserRound,
  },
  {
    href: "/settings/account",
    label: "Account",
    description: "Sessions and sign-in methods",
    icon: ShieldCheck,
  },
  {
    href: "/settings/models",
    label: "AI & Models",
    description: "Quota and your own API keys",
    icon: KeyRound,
  },
] as const;

const UPCOMING: { label: string; icon: LucideIcon }[] = [];

const ITEM_BASE = "flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors";

function ItemBody({
  icon: Icon,
  label,
  description,
}: {
  icon: LucideIcon;
  label: string;
  description: string;
}) {
  return (
    <>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="flex flex-col">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{description}</span>
      </span>
    </>
  );
}

export function SettingsNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Settings sections" className="flex flex-col gap-1">
      {LINKS.map(({ href, label, description, icon }) => {
        const active = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              ITEM_BASE,
              active
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
            )}
          >
            <ItemBody icon={icon} label={label} description={description} />
          </Link>
        );
      })}

      {UPCOMING.map(({ label, icon }) => (
        <span
          key={label}
          aria-disabled="true"
          className={cn(ITEM_BASE, "cursor-not-allowed opacity-50")}
        >
          <ItemBody icon={icon} label={label} description="Coming soon" />
        </span>
      ))}
    </nav>
  );
}
