import "server-only";

import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { log } from "@/lib/logger";
import { RESUME_LIMITS } from "@/lib/resume-limits";
import { ResumeUploadError } from "@/server/resume/pdf/errors";
import type { PdfPage } from "@/server/resume/pdf/layout";

const logger = log("resume:pdf");

/**
 * Runs the PDF reader (extract-child.mjs) and stops it when it misbehaves.
 *
 * A PDF is compressed data plus a small drawing language, so a file of a few
 * kilobytes can unpack to gigabytes or draw forever. No check on the file's
 * size catches that, and inspecting the file for it means parsing it, which is
 * the thing being attacked. So nothing here tries to recognise a bomb. The
 * reader gets a fixed amount of time and memory, and whatever exceeds it is
 * killed without taking the web server along.
 */
const TIMEOUT_MS = 10_000;
/** Resident memory. The reader idles near 100 MB, and a real resume adds little. */
const MAX_RSS_BYTES = 350 * 1024 * 1024;
const MEMORY_POLL_MS = 20;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/** Readers running at once, and uploads allowed to wait for one. */
const MAX_PARALLEL = 2;
const MAX_WAITING = 8;

const ROOT = process.cwd();
const READER_DIR = join(/* turbopackIgnore: true */ ROOT, "src/server/resume/pdf");
const LIBRARY_DIR = join(/* turbopackIgnore: true */ ROOT, "node_modules/unpdf");

const TOO_HEAVY =
  "That PDF takes too much work to open safely. Export a fresh copy from your editor and try again.";
const UNREADABLE = "That file could not be read as a PDF. Export a fresh copy and try again.";

type ReaderResult =
  | { pages: PdfPage[]; truncated: boolean }
  | { error: "encrypted" | "too-many-pages" | "unreadable" };

let running = 0;
const waiting: (() => void)[] = [];

async function takeSlot(): Promise<void> {
  if (running < MAX_PARALLEL) {
    running++;
    return;
  }
  if (waiting.length >= MAX_WAITING) {
    throw new ResumeUploadError("Too many resumes are being read. Try again in a minute.", 503);
  }
  // The slot is handed over by releaseSlot, so `running` does not change.
  await new Promise<void>((resolve) => waiting.push(resolve));
}

function releaseSlot(): void {
  const next = waiting.shift();
  if (next) next();
  else running--;
}

export async function extractPdf(
  bytes: Uint8Array,
): Promise<{ pages: PdfPage[]; truncated: boolean }> {
  await takeSlot();
  let result: ReaderResult;
  try {
    result = await runReader(bytes);
  } finally {
    releaseSlot();
  }

  if (!("error" in result)) return result;
  if (result.error === "encrypted") {
    throw new ResumeUploadError(
      "That PDF is password protected. Remove the password and try again.",
      422,
    );
  }
  if (result.error === "too-many-pages") {
    throw new ResumeUploadError(
      `That PDF has more than ${RESUME_LIMITS.maxPages} pages. Upload just your resume.`,
      422,
    );
  }
  throw new ResumeUploadError(UNREADABLE, 422);
}

function runReader(bytes: Uint8Array): Promise<ReaderResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        // Node's own sandbox: with it on, the network, child processes and
        // every file outside these two folders are refused.
        ...(process.allowedNodeEnvironmentFlags.has("--permission")
          ? ["--permission", `--allow-fs-read=${READER_DIR}`, `--allow-fs-read=${LIBRARY_DIR}`]
          : []),
        "--max-old-space-size=192",
        join(READER_DIR, "extract-child.mjs"),
        JSON.stringify({ maxPages: RESUME_LIMITS.maxPages, maxChars: RESUME_LIMITS.maxChars }),
      ],
      {
        // Nothing inherited: the server's environment holds every secret it has.
        env: {} as NodeJS.ProcessEnv,
        stdio: ["pipe", "pipe", "ignore"],
        windowsHide: true,
      },
    );

    const chunks: Buffer[] = [];
    let size = 0;
    let stopped: string | null = null;
    const stop = (reason: string) => {
      stopped ??= reason;
      child.kill("SIGKILL");
    };

    const timer = setTimeout(() => stop("timeout"), TIMEOUT_MS);
    const memory = setInterval(() => {
      void residentBytes(child.pid).then((rss) => {
        if (rss !== null && rss > MAX_RSS_BYTES) stop("memory");
      });
    }, MEMORY_POLL_MS);

    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) stop("output");
      else chunks.push(chunk);
    });
    // Killing the reader while the file is still being sent breaks the pipe.
    child.stdin.on("error", () => {});
    child.stdin.end(bytes);

    const settle = () => {
      clearTimeout(timer);
      clearInterval(memory);
    };
    child.on("error", (error) => {
      settle();
      reject(error);
    });
    child.on("close", (code) => {
      settle();
      if (stopped) {
        logger.warn({ reason: stopped, bytes: bytes.length }, "stopped a PDF that asked too much");
        reject(new ResumeUploadError(TOO_HEAVY, 422));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as ReaderResult);
      } catch {
        // It crashed: out of heap, or a bug in the parser.
        logger.warn({ code, bytes: bytes.length }, "the PDF reader ended without an answer");
        reject(new ResumeUploadError(TOO_HEAVY, 422));
      }
    });
  });
}

/**
 * The reader's resident memory, on Linux. V8's heap limit does not cover the
 * buffers a stream is decompressed into, so it has to be measured from
 * outside. Elsewhere (a Mac in development) the time limit is what is left.
 */
async function residentBytes(pid: number | undefined): Promise<number | null> {
  if (process.platform !== "linux" || pid === undefined) return null;
  try {
    const statm = await readFile(`/proc/${pid}/statm`, "utf8");
    return Number(statm.split(" ")[1]) * 4096;
  } catch {
    return null;
  }
}
