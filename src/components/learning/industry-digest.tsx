import { ExternalLink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { IndustryUpdateKind } from "@/generated/prisma/enums";

/**
 * What changed in the field.
 *
 * A server component: it renders rows that were fetched on a schedule and
 * holds no state, so there is no reason to ship it to the browser.
 */

const KIND_LABELS: Record<IndustryUpdateKind, string> = {
  TOOL_RELEASE: "Release",
  FRAMEWORK: "Ecosystem",
  REGULATION: "Regulation",
  MARKET: "Market",
  RESEARCH: "Research",
};

type Update = {
  id: string;
  kind: IndustryUpdateKind;
  title: string;
  summary: string;
  url: string;
  source: string;
  publishedAt: Date;
};

export function IndustryDigest({
  updates,
  industry,
}: {
  updates: Update[];
  industry: string | null;
}) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">What changed</CardTitle>
        <CardDescription>
          {updates.length > 0
            ? `Recent, well-read stories in ${industry ?? "your field"}.`
            : "Nothing collected yet."}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        {updates.length === 0 ? (
          /**
           * Said plainly rather than filled with stories from another
           * industry. A digest that pads itself is one a user learns to
           * distrust.
           */
          <p className="text-sm text-muted-foreground">
            {industry
              ? "The sources behind this digest cover some fields far better than others, and nothing recent came back for yours. It refreshes daily."
              : "Set your industry in your profile and this fills in."}
          </p>
        ) : (
          updates.map((update) => (
            <div key={update.id} className="border-b pb-3 last:border-0 last:pb-0">
              <div className="mb-1 flex items-center gap-2">
                <Badge variant="outline" className="text-xs font-normal">
                  {KIND_LABELS[update.kind]}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {update.publishedAt.toLocaleDateString(undefined, {
                    day: "numeric",
                    month: "short",
                  })}{" "}
                  · {update.source}
                </span>
              </div>

              <a
                href={update.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm font-medium hover:underline"
              >
                {update.title}
                <ExternalLink className="ml-1 inline h-3 w-3" />
              </a>

              <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{update.summary}</p>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
