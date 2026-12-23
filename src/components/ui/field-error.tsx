import { cn } from "@/lib/utils";

/**
 * A validation message under its field.
 *
 * Rendered only while there is one, so the field can name it in
 * aria-describedby without an empty or hidden element being read out.
 */
function FieldError({
  id,
  message,
  className,
}: {
  id: string;
  message?: string;
  className?: string;
}) {
  if (!message) return null;
  return (
    <p id={id} className={cn("text-sm text-destructive", className)}>
      {message}
    </p>
  );
}

/** The props that tie an input to its FieldError and optional hint. */
function describeField(id: string, error?: { message?: string }, hintId?: string) {
  const describedBy = [error ? `${id}-error` : null, hintId ?? null].filter(Boolean).join(" ");
  return {
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy || undefined,
  } as const;
}

export { FieldError, describeField };
