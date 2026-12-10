"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { getResumeVersions, restoreResumeVersion } from "@/actions/resume";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type Version = Awaited<ReturnType<typeof getResumeVersions>>[number];

/**
 * Earlier drafts.
 *
 * `ResumeVersion` existed in the schema with nothing reading or writing it, so
 * every save overwrote the last draft irrecoverably — in an editor whose whole
 * purpose is rewording. Loaded when the dialog opens: most sessions never
 * look.
 */
export function VersionHistory({ resumeId }: { resumeId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [pending, startTransition] = useTransition();

  function load(next: boolean) {
    setOpen(next);
    if (!next) return;

    startTransition(async () => {
      try {
        setVersions(await getResumeVersions(resumeId));
      } catch {
        toast.error("Could not load the history");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={load}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <History className="mr-2 h-4 w-4" />
          History
        </Button>
      </DialogTrigger>

      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Earlier versions</DialogTitle>
          <DialogDescription>
            Each one is the resume as it was before a change. Restoring keeps the current text as
            a version too.
          </DialogDescription>
        </DialogHeader>

        {pending && !versions ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : versions && versions.length > 0 ? (
          <div className="space-y-3">
            {versions.map((version) => (
              <div key={version.id} className="rounded-lg border p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">
                      Version {version.version}
                      {version.note ? (
                        <span className="text-muted-foreground font-normal"> — {version.note}</span>
                      ) : null}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {version.createdAt.toLocaleString()}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      startTransition(async () => {
                        try {
                          await restoreResumeVersion(resumeId, version.id);
                          toast.success(`Restored version ${version.version}`);
                          setOpen(false);
                          // The editor's form state is seeded on the server,
                          // so a refresh is what makes the restore visible.
                          router.refresh();
                        } catch (error) {
                          toast.error(
                            error instanceof Error ? error.message : "Could not restore that",
                          );
                        }
                      })
                    }
                  >
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                    Restore
                  </Button>
                </div>
                <pre className="text-muted-foreground mt-2 max-h-28 overflow-hidden whitespace-pre-wrap text-xs">
                  {version.content.slice(0, 400)}
                  {version.content.length > 400 ? "…" : ""}
                </pre>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground py-6 text-center text-sm">
            No earlier versions yet. One is kept each time you save a change.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
