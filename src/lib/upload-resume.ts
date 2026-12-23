import { RESUME_LIMITS } from "@/lib/resume-limits";
import type { AiActionResult } from "@/server/ai/result";

const failure = (message: string) =>
  ({ ok: false, code: null, message, byokWouldHelp: false }) as const;

/** What the browser can already tell is wrong with a file, or null. */
export function checkResumeFile(file: File): string | null {
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
    return "Choose a PDF. Other file types are not accepted.";
  }
  if (file.size > RESUME_LIMITS.maxBytes) {
    return `That file is over ${RESUME_LIMITS.maxBytes / 1024 / 1024} MB. Export a smaller PDF.`;
  }
  return null;
}

/** Sends the file as the whole request body, which is what the server expects. */
export async function uploadResume<T>(
  path: string,
  file: File,
  params: Record<string, string>,
): Promise<AiActionResult<T>> {
  try {
    const response = await fetch(`${path}?${new URLSearchParams(params)}`, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: file,
    });
    if (response.status === 401) return failure("You have been signed out. Sign in and try again.");
    return (await response.json()) as AiActionResult<T>;
  } catch {
    return failure("The upload did not go through. Check your connection and try again.");
  }
}
