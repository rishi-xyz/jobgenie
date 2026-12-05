import { Briefcase, BookOpen, FileText, Newspaper, TrendingUp } from "lucide-react";

import type { Citation } from "@/server/rag/ground";
import type { DocumentKind } from "@/generated/prisma/enums";
import { cn } from "@/lib/utils";

/**
 * What a generated answer was grounded in (task 4.4).
 *
 * Shown because a grounded answer and an invented one look identical on the
 * page. Naming the passages the model was given is the only way a user can
 * tell "this came from my resume" from "the model made this up", and it is
 * also how they notice that the resume it used is three versions old.
 *
 * Each chip links to its source. `title` carries the snippet, so hovering
 * shows the passage itself without a tooltip primitive — those arrive with the
 * component layer in task 6.2.
 */

const ICONS: Record<DocumentKind, typeof FileText> = {
  RESUME: FileText,
  JOB: Briefcase,
  INDUSTRY_INSIGHT: TrendingUp,
  INDUSTRY_UPDATE: Newspaper,
  LEARNING_ITEM: BookOpen,
};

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
          const label = (
            <>
              <Icon className="size-3.5 shrink-0" aria-hidden />
              <span className="max-w-[18rem] truncate">{citation.title}</span>
              <span className="font-mono text-[0.65rem] text-muted-foreground">
                {citation.marker}
              </span>
            </>
          );

          return (
            <li key={citation.chunkId}>
              {citation.href ? (
                /**
                 * A plain anchor rather than `next/link`: a citation's href is
                 * computed at runtime and is usually a third-party URL, which
                 * `typedRoutes` cannot check. Losing client-side navigation on
                 * a source chip costs nothing.
                 */
                <a
                  href={citation.href}
                  title={citation.snippet}
                  // An external source (a posting, an article) opens in a new
                  // tab; an internal one navigates in place.
                  target={citation.href.startsWith("/") ? undefined : "_blank"}
                  rel={citation.href.startsWith("/") ? undefined : "noreferrer"}
                  className="flex items-center gap-1.5 rounded-full border bg-muted/60 px-2.5 py-1 text-xs transition-colors hover:bg-muted"
                >
                  {label}
                </a>
              ) : (
                <span
                  title={citation.snippet}
                  className="flex items-center gap-1.5 rounded-full border bg-muted/60 px-2.5 py-1 text-xs"
                >
                  {label}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
