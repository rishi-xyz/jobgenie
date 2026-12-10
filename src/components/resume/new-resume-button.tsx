"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { createResume } from "@/actions/resume";
import { Button } from "@/components/ui/button";

/** Creates a resume and opens it, rather than leaving the user on the list. */
export function NewResumeButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          try {
            const resume = await createResume();
            router.push(`/resume/${resume.id}`);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not create a resume");
          }
        })
      }
    >
      {pending ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <Plus className="mr-2 h-4 w-4" />
      )}
      New resume
    </Button>
  );
}
