"use client";

import { Ellipsis } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { hidesNavigation, isActive, MORE_LINKS, TAB_LINKS } from "@/components/globals/nav-links";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const TAB =
  "relative flex h-16 w-full flex-col items-center justify-center gap-1 text-xs transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset";

/** The current tab carries a bar as well as a colour, so it is not colour alone. */
const TAB_ACTIVE =
  "font-medium text-primary before:absolute before:inset-x-4 before:top-0 before:h-0.5 before:rounded-full before:bg-primary";

/**
 * Phone and tablet navigation, in reach of a thumb.
 *
 * The old header put every control in one row, which was wider than a phone:
 * the theme switch and the account menu were off the right edge, unreachable.
 */
export function MobileTabs() {
  const pathname = usePathname();
  if (hidesNavigation(pathname)) return null;

  const moreActive = MORE_LINKS.some((link) => isActive(pathname, link.href));

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {TAB_LINKS.map(({ href, label, short, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(TAB, active ? TAB_ACTIVE : "text-muted-foreground")}
              >
                <Icon className="size-5" aria-hidden="true" />
                {short ?? label}
              </Link>
            </li>
          );
        })}
        <li>
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(TAB, moreActive ? TAB_ACTIVE : "text-muted-foreground")}
            >
              <Ellipsis className="size-5" aria-hidden="true" />
              More
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={8} className="w-52">
              {MORE_LINKS.map(({ href, label, icon: Icon }) => (
                <DropdownMenuItem key={href} asChild>
                  <Link
                    href={href}
                    aria-current={isActive(pathname, href) ? "page" : undefined}
                    className="flex min-h-11 items-center gap-3"
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    {label}
                  </Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </li>
      </ul>
    </nav>
  );
}
