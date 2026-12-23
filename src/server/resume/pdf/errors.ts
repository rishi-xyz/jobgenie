/**
 * A resume upload that was refused, with a reason the person can act on.
 * `message` is always safe to show: it never carries parser output.
 */
export class ResumeUploadError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 415 | 422 | 429 | 503,
  ) {
    super(message);
    this.name = "ResumeUploadError";
  }
}
