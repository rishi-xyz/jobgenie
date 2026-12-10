"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

/**
 * Downloads the resume as text in a PDF.
 *
 * jsPDF is ~350KB, and loading it on a page nobody is exporting from is
 * 350KB spent on nothing — so it is imported when the button is pressed.
 */
export function DownloadPdfButton({
  content,
  name,
  title,
  variant = "outline",
}: {
  content: string;
  name: string | null;
  title: string;
  variant?: "outline" | "default" | "ghost";
}) {
  const [working, setWorking] = useState(false);

  async function download() {
    if (!content.trim()) {
      toast.error("There is nothing to export yet");
      return;
    }

    setWorking(true);
    try {
      const { renderResumePdf, resumeFileName } = await import("@/lib/resume-pdf");
      renderResumePdf(content, { fallbackName: name ?? undefined }).save(
        resumeFileName(name, title),
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not build the PDF");
    } finally {
      setWorking(false);
    }
  }

  return (
    <Button onClick={download} variant={variant} disabled={working}>
      {working ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <Download className="mr-2 h-4 w-4" />
      )}
      Download PDF
    </Button>
  );
}
