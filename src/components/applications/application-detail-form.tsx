"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import {
  addApplicationNote,
  deleteApplication,
  updateApplicationDetails,
} from "@/actions/applications";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/**
 * Notes, the next-action reminder, and deletion.
 *
 * One form rather than three inline-editable fields: a tracker's notes are
 * written in bursts after a call, not character by character, and autosaving
 * every keystroke would be a write per letter for no benefit.
 */
export function ApplicationDetailForm({
  applicationId,
  notes,
  nextAction,
  nextActionAt,
}: {
  applicationId: string;
  notes: string | null;
  nextAction: string | null;
  nextActionAt: Date | null;
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    startTransition(async () => {
      try {
        await updateApplicationDetails(applicationId, {
          notes: String(form.get("notes") ?? ""),
          nextAction: String(form.get("nextAction") ?? ""),
          nextActionAt: String(form.get("nextActionAt") ?? ""),
        });
        toast.success("Saved");
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not save that");
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="nextAction">Next action</Label>
        <Input
          id="nextAction"
          name="nextAction"
          defaultValue={nextAction ?? ""}
          placeholder="Follow up with the recruiter"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="nextActionAt">By when</Label>
        <Input
          id="nextActionAt"
          name="nextActionAt"
          type="date"
          // The server stores the end of the chosen day, so the value round
          // trips as the same date in every timezone.
          defaultValue={nextActionAt ? nextActionAt.toISOString().slice(0, 10) : ""}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="notes">Notes</Label>
        <Textarea id="notes" name="notes" rows={6} defaultValue={notes ?? ""} />
      </div>

      <div className="flex items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="ml-auto text-destructive">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this application?</AlertDialogTitle>
              <AlertDialogDescription>
                Its timeline goes with it. The posting itself stays on the job board.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it</AlertDialogCancel>
              <AlertDialogAction
                onClick={() =>
                  startTransition(async () => {
                    try {
                      await deleteApplication(applicationId);
                      toast.success("Deleted");
                      router.push("/applications");
                    } catch (error) {
                      toast.error(error instanceof Error ? error.message : "Could not delete that");
                    }
                  })
                }
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </form>
  );
}

/** Adds a comment to the timeline without moving the card. */
export function AddNoteForm({ applicationId }: { applicationId: string }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const note = String(new FormData(form).get("note") ?? "");

        startTransition(async () => {
          try {
            await addApplicationNote(applicationId, note);
            form.reset();
            router.refresh();
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not add that note");
          }
        });
      }}
    >
      <Input name="note" placeholder="Add to the timeline…" aria-label="Timeline note" required />
      <Button type="submit" variant="outline" disabled={pending}>
        Add
      </Button>
    </form>
  );
}
