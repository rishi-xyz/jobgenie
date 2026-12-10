import { Briefcase, BookOpen, FileText, Newspaper, TrendingUp } from "lucide-react";

import type { Citation } from "@/server/rag/ground";
import type { DocumentKind } from "@/generated/prisma/enums";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * What a generated answer was grounded in (task 4.4).
 *
 * Shown because a grounded answer and an invented one look identical on the
 * page. Naming the passages the model was given is the only way a user can
 * tell "this came from my resume" from "the model made this up", and it is
 * also how they notice that the resume it used is three versions old.
 *
 * Each chip links to its source and reveals its passage on hover or focus.
 * That passage used to live in a `title` attribute, which no touch user and no
 * keyboard user ever saw; it is now the tooltip primitive from task 6.2.
 */

const ICONS: Record<DocumentKind, typeof FileText> = {
  RESUME: FileText,
  JOB: Briefcase,
  INDUSTRY_INSIGHT: TrendingUp,
  INDUSTRY_UPDATE: Newspaper,
  LEARNING_ITEM: BookOpen,
};

const CHIP = "flex items-center gap-1.5 rounded-full border bg-muted/60 px-2.5 py-1 text-xs";

export default function SourceChips({
  citations,
  className,
}: {
  citations: Citation[];
  className?: string;
}) {
  if (citations.length === 0) return null;

  return (
    <div className={cn("space-y-2", className)}>
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Grounded in {citations.length} {citations.length === 1 ? "source" : "sources"}
      </p>
      <ul className="flex flex-wrap gap-2">
        {citations.map((citation) => {
          const Icon = ICONS[citation.kind];
          const external = citation.href ? !citation.href.startsWith("/") : false;
          const label = (
            <>
              <Icon className="size-3.5 shrink-0" aria-hidden />
              <span className="max-w-[18rem] truncate">{citation.title}</span>
              <span className="font-mono text-[0.65rem] text-muted-foreground">
                {citation.marker}
              </span>
            </>
          );

          const chip = citation.href ? (
            /**
             * A plain anchor rather than `next/link`: a citation's href is
             * computed at runtime and is usually a third-party URL, which
             * `typedRoutes` cannot check. Losing client-side navigation on
             * a source chip costs nothing.
             */
            <a
              href={citation.href}
              // An external source (a posting, an article) opens in a new
              // tab; an internal one navigates in place.
              target={external ? "_blank" : undefined}
              rel={external ? "noreferrer" : undefined}
              className={cn(CHIP, "transition-colors hover:bg-muted")}
            >
              {label}
            </a>
          ) : (
            /**
             * Focusable even without an href: the snippet is the point of the
             * chip, and a tooltip a keyboard user cannot reach is decoration.
             */
            <span tabIndex={0} className={cn(CHIP, "focus-visible:ring-2 focus-visible:ring-ring")}>
              {label}
            </span>
          );

          if (!citation.snippet) return <li key={citation.chunkId}>{chip}</li>;

          return (
            <li key={citation.chunkId}>
              <Tooltip>
                <TooltipTrigger asChild>{chip}</TooltipTrigger>
                {/* `collisionPadding` keeps a long passage off the viewport
                    edge; the chips wrap, so one can sit flush against it. */}
                <TooltipContent collisionPadding={8} className="max-w-sm leading-relaxed">
                  {citation.snippet}
                </TooltipContent>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
