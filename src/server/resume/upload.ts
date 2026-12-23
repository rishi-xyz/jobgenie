import "server-only";

import { redactContact, looksLikeResume, removeInstructions } from "@/server/resume/guard";
import { RESUME_LIMITS } from "@/lib/resume-limits";
import { ResumeUploadError } from "@/server/resume/pdf/errors";
import { extractPdf } from "@/server/resume/pdf/extract";
import { layoutToMarkdown } from "@/server/resume/pdf/layout";

/**
 * From an HTTP request to the text of a resume, refusing as early as possible.
 *
 * The order is the cheapest check first, and nothing is written anywhere: the
 * bytes and the text live in memory for the length of one request.
 *
 * The PDF is the whole request body rather than a form field. There is no
 * multipart parser to attack, the size can be enforced while reading, and
 * `application/pdf` is not a type another site can send with the user's
 * cookies without the browser asking this server first.
 */

export type ReadResume = {
  /** What the checks run on: everything that was read, minus the cut lines. */
  text: string;
  /** The same without contact details. The only version a model may see. */
  forModel: string;
  notes: ResumeNotes;
};

export type ResumeNotes = {
  /** Lines left out because they were written to an AI, not to an employer. */
  removed: string[];
  /** The file had text too small to see, or outside the page. */
  hiddenText: boolean;
  /** The file was longer than we read. */
  truncated: boolean;
};

const PDF_ONLY = "Upload your resume as a PDF. Other file types are not accepted.";
const TOO_BIG = `That file is over ${RESUME_LIMITS.maxBytes / 1024 / 1024} MB. Export a smaller PDF and try again.`;

/** Uploads one person may make in the window. In memory, so per server process. */
const WINDOW_MS = 10 * 60_000;
const MAX_IN_WINDOW = 10;
const recent = new Map<string, number[]>();
const reading = new Set<string>();

export async function readResumeUpload(request: Request, userId: string): Promise<ReadResume> {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/pdf") throw new ResumeUploadError(PDF_ONLY, 415);
  if (Number(request.headers.get("content-length") ?? 0) > RESUME_LIMITS.maxBytes) {
    throw new ResumeUploadError(TOO_BIG, 413);
  }

  countUpload(userId);
  if (reading.has(userId)) {
    throw new ResumeUploadError(
      "Your last upload is still being read. Wait for it to finish.",
      429,
    );
  }
  reading.add(userId);
  try {
    return await readResume(await readBody(request));
  } finally {
    reading.delete(userId);
  }
}

/** The part that does not depend on HTTP. */
export async function readResume(bytes: Uint8Array): Promise<ReadResume> {
  // The name and the declared type are the sender's word; this is the file's.
  if (!startsWithPdfHeader(bytes)) throw new ResumeUploadError(PDF_ONLY, 415);

  const { pages, truncated } = await extractPdf(bytes);
  const layout = layoutToMarkdown(pages);

  if (layout.text.replace(/\s/g, "").length < RESUME_LIMITS.minChars) {
    throw new ResumeUploadError(
      "There is almost no text in that PDF. It may be a scan or a picture, which hiring systems cannot read either. Export it from your editor as text.",
      422,
    );
  }

  const { text, removed } = removeInstructions(layout.text);
  if (!looksLikeResume(text)) {
    throw new ResumeUploadError(
      "That PDF does not look like a resume. It needs things like contact details, dates and section headings.",
      422,
    );
  }

  return {
    text,
    forModel: redactContact(text),
    notes: {
      removed: removed.slice(0, 3).map((line) => line.slice(0, 200)),
      hiddenText: layout.hiddenChars > 20,
      truncated,
    },
  };
}

function startsWithPdfHeader(bytes: Uint8Array): boolean {
  return Buffer.from(bytes.subarray(0, 5)).toString("latin1") === "%PDF-";
}

/** Content-Length can be missing or a lie, so the limit is applied to what arrives. */
async function readBody(request: Request): Promise<Uint8Array> {
  if (!request.body) throw new ResumeUploadError(PDF_ONLY, 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > RESUME_LIMITS.maxBytes) throw new ResumeUploadError(TOO_BIG, 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function countUpload(userId: string): void {
  const now = Date.now();
  for (const [id, times] of recent) {
    if (now - times[times.length - 1] > WINDOW_MS) recent.delete(id);
  }
  const times = (recent.get(userId) ?? []).filter((time) => now - time < WINDOW_MS);
  if (times.length >= MAX_IN_WINDOW) {
    throw new ResumeUploadError("That is a lot of uploads. Try again in ten minutes.", 429);
  }
  recent.set(userId, [...times, now]);
}
