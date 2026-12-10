"use client";

import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";

import { cn } from "@/lib/utils";

/**
 * The tooltip primitive (task 6.2).
 *
 * Until now supplemental text was carried by the `title` attribute — on source
 * chips, on truncated job titles, on the icon-only header buttons. `title` is
 * the one piece of tooltip UI that is wrong on every axis that matters: it
 * never appears on touch, it never appears on keyboard focus, its delay is not
 * controllable, it cannot be dismissed with Escape, and a pointer cannot move
 * into it to read a snippet that is longer than the screen is wide — the last
 * three being exactly what WCAG 1.4.13 (Content on Hover or Focus) requires of
 * content shown on hover.
 *
 * ## Why Radix and not `popover="hint"` + `interestfor`
 *
 * The platform now has a purpose-built answer for this, and it is the better
 * one on paper: a hint popover is in the top layer, light-dismisses, and takes
 * its accessible wiring from the attribute itself. It is also, today, Chrome
 * and Edge only for `interestfor`, with no Safari support for `popover="hint"`
 * and no Firefox support for the anchor positioning that tethers it — so
 * shipping it means three conditional polyfills (`interestfor`,
 * `@oddbird/popover-polyfill`, `@oddbird/css-anchor-positioning`), two sets of
 * CSS selectors (`:is(:interest-source, .interest-source)`), and a
 * `beforetoggle` shim that rewrites `hint` to `auto` where `hint` is unknown,
 * or else a tooltip that opens centred in the viewport for a third of users.
 *
 * This file is one dependency that every browser the app supports already
 * handles, next to the ten other Radix primitives in this directory. The
 * accessibility rules are the same either way and are honoured here: content
 * gets `role="tooltip"`, the trigger gets `aria-describedby` (never
 * `aria-expanded` — a chip that is really a link must not announce itself as
 * collapsed, because Enter navigates instead of expanding), focus never moves
 * into the tooltip, and the content stays hoverable.
 *
 * Because a description is not reliably announced when reading through a page,
 * nothing a user *needs* belongs in here: a citation snippet is a preview of
 * a source they can also open, which is exactly the content this is for.
 */

function TooltipProvider({
  delayDuration = 200,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  );
}

/**
 * Carries its own provider, so a tooltip can be dropped anywhere without a
 * root-level wrapper. Nesting providers is harmless; the innermost wins.
 */
function Tooltip({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return (
    <TooltipProvider>
      <TooltipPrimitive.Root data-slot="tooltip" {...props} />
    </TooltipProvider>
  );
}

function TooltipTrigger({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

function TooltipContent({
  className,
  sideOffset = 6,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          "z-50 w-fit max-w-xs origin-(--radix-tooltip-content-transform-origin) rounded-md border bg-popover px-3 py-1.5 text-xs text-popover-foreground shadow-md",
          "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95",
          className,
        )}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
