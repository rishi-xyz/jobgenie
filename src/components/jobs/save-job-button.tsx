"use client";

import { Bookmark, BookmarkCheck, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { saveJob } from "@/actions/jobs";
import { Button } from "@/components/ui/button";
import { STAGE_LABELS } from "@/components/applications/stage-meta";
import type { ApplicationStage } from "@/generated/prisma/enums";

/**
 * Save a posting to the tracker, or unsave it.
 *
 * `useTransition` rather than a bare async handler so the button can show that
 * it is working: the action is a round trip plus a revalidation, and an
 * unchanged bookmark icon for 300ms reads as a dead button and gets clicked
 * twice.
 *
 * Once a posting has moved past SAVED it is no longer a toggle. An applied-to
 * posting carries its own history — events, notes, next actions — and a second
 * click on a bookmark must not be able to delete that, so the server refuses
 * and the button says where to go instead.
 */
export function SaveJobButton({
  jobId,
  saved,
  stage,
  className,
}: {
  jobId: string;
  saved: boolean;
  stage?: ApplicationStage | null;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const tracked = stage !== null && stage !== undefined && stage !== "SAVED";

  function onClick() {
    startTransition(async () => {
      try {
        const result = await saveJob(jobId);
        toast.success(
          tracked
            ? "Already in your tracker"
            : result.saved
              ? "Saved to your tracker"
              : "Removed from your tracker",
        );
        // The action revalidates /jobs, but this component may be rendered on
        // a detail page that also shows the stage.
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not save that posting");
      }
    });
  }

  const Icon = pending ? Loader2 : saved ? BookmarkCheck : Bookmark;

  return (
    <Button
      type="button"
      variant={saved ? "secondary" : "outline"}
      size="sm"
      onClick={onClick}
      disabled={pending}
      className={className}
      aria-pressed={saved}
    >
      <Icon className={pending ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden="true" />
      {tracked ? STAGE_LABELS[stage] : saved ? "Saved" : "Save"}
    </Button>
  );
}
