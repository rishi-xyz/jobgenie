"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { addManualApplication } from "@/actions/applications";
import { ALL_STAGES, STAGE_LABELS } from "@/components/applications/stage-meta";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ApplicationStage } from "@/generated/prisma/enums";

/**
 * Entering a posting the board does not have.
 *
 * Four free feeds cover a fraction of what people actually apply to —
 * referrals, company career pages, anything behind a login — and a tracker
 * that can only hold postings it ingested itself is a tracker nobody can use
 * for their real search.
 */
export function AddApplicationDialog() {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<ApplicationStage>("APPLIED");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    startTransition(async () => {
      try {
        await addManualApplication({
          title: String(form.get("title") ?? ""),
          company: String(form.get("company") ?? ""),
          url: String(form.get("url") ?? ""),
          notes: String(form.get("notes") ?? ""),
          stage,
        });
        toast.success("Added to your tracker");
        setOpen(false);
        router.refresh();
      } catch (error) {
        // The action validates with zod, so this is where "that does not look
        // like a link" reaches the user.
        toast.error(error instanceof Error ? error.message : "Could not add that application");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add application
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add an application</DialogTitle>
          <DialogDescription>
            For a role you found somewhere other than the job board.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="manual-title">Role</Label>
            <Input id="manual-title" name="title" required placeholder="Senior Backend Engineer" />
          </div>

          <div className="space-y-2">
            <Label htmlFor="manual-company">Company</Label>
            <Input id="manual-company" name="company" required placeholder="Acme" />
          </div>

          <div className="space-y-2">
            <Label htmlFor="manual-url">Link (optional)</Label>
            <Input id="manual-url" name="url" type="url" placeholder="https://…" />
          </div>

          <div className="space-y-2">
            <Label htmlFor="manual-stage">Stage</Label>
            <Select value={stage} onValueChange={(value) => setStage(value as ApplicationStage)}>
              <SelectTrigger id="manual-stage">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ALL_STAGES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {STAGE_LABELS[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="manual-notes">Notes (optional)</Label>
            <Textarea id="manual-notes" name="notes" rows={3} placeholder="Referred by…" />
          </div>

          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Adding…" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
