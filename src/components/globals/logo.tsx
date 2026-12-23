import { cn } from "@/lib/utils";

/**
 * The landing page's lamp, reduced to what survives at 16 pixels. The same
 * drawing as src/app/icon.svg. Its colours are fixed: it has its own background,
 * so it does not change with the theme.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8 shrink-0", className)} aria-hidden="true">
      <rect width="32" height="32" rx="10" fill="#831974" />
      <path
        d="M26 12.5c-1.5-3 1.5-5-1-8"
        fill="none"
        stroke="#f492c1"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path d="M12 23h7l2.5 3.5h-12z" fill="#f98f2b" />
      <path
        d="M5.5 15h13.5c3.5 0 4.5-1.5 7-2.800l1.800 1.900c-2 5-6 9.900-13 9.900-6 0-9.5-4-9.300-9z"
        fill="#fdc42a"
      />
      <path
        d="M10 13.5c.4-3.5 2.800-4 3.700-6 .4-.9 1.700-.9 2.100 0 .9 2 3.300 2.5 3.700 6z"
        fill="#fdc42a"
      />
    </svg>
  );
}

/** Mark and name. The name is text, so a link around this needs no label. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex w-fit items-center gap-2", className)}>
      <LogoMark />
      <span className="font-display text-lg font-bold tracking-tight">JobGenie</span>
    </span>
  );
}
