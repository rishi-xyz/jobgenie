"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { refreshMyMatches } from "@/actions/jobs";
import { Button } from "@/components/ui/button";

/**
 * Rescore this user's matches now.
 *
 * The schedule runs every six hours, which suits a corpus that changes a few
 * hundred postings a day but not the minute after someone finishes onboarding
 * or changes their profile — when an empty or stale match list is the first
 * thing they see. It costs no model calls, so there is nothing to meter.
 */
export function RefreshMatchesButton({ variant = "outline" }: { variant?: "outline" | "default" }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <Button
      type="button"
      variant={variant}
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          try {
            const result = await refreshMyMatches();
            toast.success(
              result.scored === 0
                ? "No recent postings to score yet"
                : `Scored ${result.scored} postings`,
            );
            router.refresh();
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not refresh matches");
          }
        })
      }
    >
      <RefreshCw className={pending ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden="true" />
      {pending ? "Scoring…" : "Refresh matches"}
    </Button>
  );
}
