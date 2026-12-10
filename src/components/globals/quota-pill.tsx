import { Infinity as InfinityIcon, Gauge } from "lucide-react";
import Link from "next/link";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { getQuotaStatus } from "@/server/ai/quota";

/**
 * The daily allowance, in the app shell (task 6.1).
 *
 * The settings page has carried a full quota card since task 3.3, which is the
 * wrong place for it: nobody visits settings before generating a cover letter,
 * so the first a user learned of the cap was a feature refusing to run. The
 * number belongs where they are when they spend it.
 *
 * Deliberately not a client component polling an endpoint. It re-renders with
 * the page, which is when the number can have changed — every AI feature here
 * is a server action, and each one calls `revalidatePath` on success.
 */
const PILL = "flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs tabular-nums";

export async function QuotaPill({ userId }: { userId: string }) {
  const quota = await getQuotaStatus(userId);

  if (quota.unlimited) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Link
            href="/settings/models"
            className={cn(PILL, "text-muted-foreground transition-colors hover:bg-muted")}
          >
            <InfinityIcon className="size-3.5 shrink-0" aria-hidden />
            <span className="sr-only">AI usage: no daily limit, your own API key. </span>
            <span aria-hidden>Own key</span>
          </Link>
        </TooltipTrigger>
        <TooltipContent>
          Your own API key, so nothing here is capped. {quota.used.toLocaleString("en")} tokens used
          today, billed to your provider.
        </TooltipContent>
      </Tooltip>
    );
  }

  const nearLimit = quota.percentUsed >= 80;
  const spent = quota.remaining === 0;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          href="/settings/models"
          className={cn(
            PILL,
            "transition-colors hover:bg-muted",
            nearLimit
              ? "border-destructive/40 font-medium text-destructive"
              : "text-muted-foreground",
          )}
        >
          <Gauge className="size-3.5 shrink-0" aria-hidden />
          {/* The visible number is a percentage, which fits; the announced
              text is the one a screen reader can act on. */}
          <span className="sr-only">
            AI usage: {quota.percentUsed}% of today&apos;s allowance used,{" "}
            {quota.remaining.toLocaleString("en")} tokens left.{" "}
          </span>
          <span aria-hidden>{quota.percentUsed}%</span>
        </Link>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">
        {spent ? (
          <>
            Today&apos;s allowance is spent. It resets at 00:00 UTC — or add your own API key to
            remove the cap.
          </>
        ) : (
          <>
            {quota.used.toLocaleString("en")} of {quota.limit.toLocaleString("en")} tokens used
            today, {quota.remaining.toLocaleString("en")} left. Resets at 00:00 UTC.
            {nearLimit ? " Adding your own API key removes the cap." : ""}
          </>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Shown while the quota query runs. The shell must not wait on it: three
 * queries for a 50-pixel pill is not a reason to delay the whole header.
 */
export function QuotaPillSkeleton() {
  return (
    <div
      className={cn(PILL, "text-transparent")}
      // Not a live region: it is replaced by the real value within a frame or
      // two, and announcing "loading" for a decorative number is noise.
      aria-hidden
    >
      <Gauge className="size-3.5 shrink-0 animate-pulse text-muted-foreground/40" aria-hidden />
    </div>
  );
}
