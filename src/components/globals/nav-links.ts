import {
  BookOpen,
  Briefcase,
  ClipboardList,
  Flame,
  Mic,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import type { Route } from "next";

export type NavLink = { href: Route; label: string; short?: string; icon: LucideIcon };

const JOBS: NavLink = { href: "/jobs", label: "Jobs", icon: Briefcase };
const APPLICATIONS: NavLink = {
  href: "/applications",
  label: "Applications",
  icon: ClipboardList,
};
const RESUME: NavLink = { href: "/resume", label: "Resume roast", short: "Roast", icon: Flame };
const INTERVIEW: NavLink = {
  href: "/interview",
  label: "Interview prep",
  short: "Interview",
  icon: Mic,
};
const LEARN: NavLink = { href: "/learn", label: "Learn", icon: BookOpen };
const INSIGHTS: NavLink = { href: "/dashboard", label: "Industry insights", icon: TrendingUp };

/** The sidebar, in the order a search goes: find, prepare, get better. */
export const NAV_GROUPS: { label: string; links: NavLink[] }[] = [
  { label: "Find work", links: [JOBS, APPLICATIONS] },
  { label: "Prepare", links: [RESUME, INTERVIEW] },
  { label: "Get better", links: [LEARN, INSIGHTS] },
];

/** The phone tab bar: four destinations, and the rest behind "More". */
export const TAB_LINKS: NavLink[] = [JOBS, APPLICATIONS, RESUME, INTERVIEW];
export const MORE_LINKS: NavLink[] = [LEARN, INSIGHTS];

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Onboarding is one form that every other page sends you back to until it is
 * done, so it is shown without the navigation.
 */
export function hidesNavigation(pathname: string): boolean {
  return pathname === "/onboarding";
}
