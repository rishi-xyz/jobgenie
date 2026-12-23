import { ExternalLink } from "lucide-react";

import { cn } from "@/lib/utils";
import type { JobSource } from "@/generated/prisma/enums";
import { attributionFor } from "@/server/jobs/attribution";

/**
 * The credit each board requires, rendered from the adapter's own terms.
 *
 * This is a licence obligation, not decoration. Remote OK's API terms, quoted
 * from the live feed: "Please link back (with follow, and without nofollow!)
 * to the URL on Remote OK and mention Remote OK as a source, so we get traffic
 * back from your site. If you do not we'll have to suspend API access."
 *
 * So `rel` is computed from `requiresFollowedLink` rather than being the
 * habitual `noopener noreferrer nofollow`: a blanket nofollow here would be a
 * quiet breach of the terms that keep the feed working. `noopener` stays, since
 * it is a security property and not an SEO one.
 */
export function SourceAttribution({
  source,
  href,
  className,
}: {
  source: JobSource;
  href: string;
  className?: string;
}) {
  const attribution = attributionFor(source);

  // MANUAL: a posting the user typed in themselves. Nobody to credit.
  if (!attribution) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel={attribution.requiresFollowedLink ? "noopener" : "noopener noreferrer"}
      className={cn(
        "inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:underline",
        className,
      )}
    >
      {attribution.notice}
      <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
    </a>
  );
}
