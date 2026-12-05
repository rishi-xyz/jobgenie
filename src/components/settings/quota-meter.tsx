import { Infinity as InfinityIcon } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { QuotaStatus } from "@/server/ai/quota";

const formatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

/**
 * The daily allowance, shown honestly.
 *
 * This is the whole business model of the app in one card: a shared free tier
 * with a real limit, lifted by bringing your own key. The previous version
 * sold $19/$49/$99 plans with dead buttons and no billing code behind them.
 */
export function QuotaMeter({ quota }: { quota: QuotaStatus }) {
  if (quota.unlimited) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <InfinityIcon className="size-5" aria-hidden="true" />
            No daily limit
          </CardTitle>
          <CardDescription>
            You are using your own API key, so requests are billed to your provider account and are
            not capped here. Usage is still recorded so you can see what the app is spending.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            {quota.used.toLocaleString()} tokens used today.
          </p>
        </CardContent>
      </Card>
    );
  }

  const nearLimit = quota.percentUsed >= 80;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Daily allowance</CardTitle>
        <CardDescription>
          Shared free tier. Resets at {formatter.format(quota.resetsAt)} (00:00 UTC).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Progress
          value={quota.percentUsed}
          aria-label={`${quota.percentUsed}% of today's token allowance used`}
        />
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <span className={nearLimit ? "font-medium text-destructive" : "text-muted-foreground"}>
            {quota.used.toLocaleString()} / {quota.limit.toLocaleString()} tokens
          </span>
          <span className="text-muted-foreground">
            {quota.remaining.toLocaleString()} remaining
          </span>
        </div>
        {nearLimit ? (
          <p className="text-sm text-muted-foreground">
            Running low. Adding your own API key below removes the cap entirely.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
