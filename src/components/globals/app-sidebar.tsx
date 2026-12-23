"use client";

import { Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Logo } from "@/components/globals/logo";
import {
  hidesNavigation,
  isActive,
  NAV_GROUPS,
  type NavLink,
} from "@/components/globals/nav-links";
import { cn } from "@/lib/utils";

/**
 * Desktop navigation.
 *
 * Every section is on screen. The header it replaces had room for two and kept
 * the other five in a "Growth Tools" menu, with nothing marking the page you
 * were on.
 */
export function AppSidebar() {
  const pathname = usePathname();
  if (hidesNavigation(pathname)) return null;

  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r bg-card lg:flex">
      <div className="flex h-14 items-center px-5">
        <Link
          href="/"
          className="rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Logo />
        </Link>
      </div>

      <nav aria-label="Main" className="flex flex-1 flex-col gap-6 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="px-3 pb-1.5 text-xs text-muted-foreground">{group.label}</p>
            <ul className="space-y-0.5">
              {group.links.map((link) => (
                <li key={link.href}>
                  <SidebarLink link={link} active={isActive(pathname, link.href)} />
                </li>
              ))}
            </ul>
          </div>
        ))}

        <div className="mt-auto border-t pt-3">
          <SidebarLink
            link={{ href: "/settings/profile", label: "Settings", icon: Settings }}
            active={isActive(pathname, "/settings")}
          />
        </div>
      </nav>
    </aside>
  );
}

function SidebarLink({ link, active }: { link: NavLink; active: boolean }) {
  const Icon = link.icon;
  return (
    <Link
      href={link.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        active
          ? "bg-primary font-medium text-primary-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {link.label}
    </Link>
  );
}
