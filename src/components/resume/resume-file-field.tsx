"use client";

import { FileText, Upload } from "lucide-react";
import { useId, useState } from "react";

import { FieldError } from "@/components/ui/field-error";
import { RESUME_LIMITS } from "@/lib/resume-limits";
import { checkResumeFile } from "@/lib/upload-resume";
import { cn } from "@/lib/utils";

/**
 * Choose or drop one PDF.
 *
 * A real file input stretched over the whole area, so clicking, dropping, the
 * keyboard and a screen reader all use the browser's own control.
 */
export function ResumeFileField({
  file,
  onChange,
  disabled,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const Icon = file ? FileText : Upload;

  return (
    <div className="space-y-2">
      <div
        className={cn(
          "relative flex items-center gap-4 rounded-xl border-2 border-dashed border-input bg-card p-5 transition-colors has-focus-visible:border-ring has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 sm:p-6",
          over && "border-primary bg-accent",
          error && "border-destructive",
          disabled && "opacity-60",
        )}
      >
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-tint-sun text-foreground">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <label htmlFor={id} className="block font-medium wrap-break-word">
            {file ? file.name : "Choose your resume, or drop it here"}
          </label>
          <p id={`${id}-hint`} className="text-sm text-muted-foreground">
            {file
              ? `${Math.max(1, Math.round(file.size / 1024))} KB. Choose again to replace it.`
              : `PDF only, up to ${RESUME_LIMITS.maxBytes / 1024 / 1024} MB and ${RESUME_LIMITS.maxPages} pages.`}
          </p>
        </div>
        <input
          id={id}
          type="file"
          accept="application/pdf,.pdf"
          disabled={disabled}
          aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
          aria-invalid={error ? true : undefined}
          className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
          onDragEnter={() => setOver(true)}
          onDragLeave={() => setOver(false)}
          onDrop={() => setOver(false)}
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            // The same file can be fixed and chosen again.
            event.target.value = "";
            if (!chosen) return;
            const problem = checkResumeFile(chosen);
            setError(problem);
            onChange(problem ? null : chosen);
          }}
        />
      </div>
      <FieldError id={`${id}-error`} message={error ?? undefined} />
    </div>
  );
}
