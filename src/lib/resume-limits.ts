/**
 * What a resume upload may cost, shared by the server that enforces it and the
 * form that says it out loud.
 */
export const RESUME_LIMITS = {
  /**
   * A text resume is well under 1 MB; the rest is room for a photo. Vercel
   * refuses any request over 4.5 MB before the app sees it, so stay below that.
   */
  maxBytes: 4 * 1024 * 1024,
  maxPages: 10,
  /** Text read out of the file before the reader stops, in characters. */
  maxChars: 40_000,
  /** Less than this and the file is a scan or a picture, not text. */
  minChars: 200,
} as const;
