import type { JobSource } from "@/generated/prisma/enums";

/**
 * What each board requires in exchange for its free feed.
 *
 * Deliberately a standalone module with no imports but the enum: the UI needs
 * this on every job card, and reaching it through the adapter registry would
 * drag four zod schemas, the normaliser and `html-to-text` into page
 * rendering. The adapters import their terms from here, so there is still one
 * definition.
 *
 * These are licence obligations quoted from the live feeds, not preferences:
 *
 *   Remote OK — "Please link back (with follow, and without nofollow!) to the
 *   URL on Remote OK and mention Remote OK as a source, so we get traffic back
 *   from your site. If you do not we'll have to suspend API access."
 *
 *   Jobicy — "Please ensure Jobicy is clearly credited with a direct link to
 *   the source, and all application buttons redirect to the original job URL
 *   provided in this feed."
 */

export type Attribution = {
  /** Display name, as the source asks to be credited. */
  name: string;
  /** Where the credit link points. */
  url: string;
  /** True when the terms require a followed link, not `rel="nofollow"`. */
  requiresFollowedLink: boolean;
  /** True when apply buttons must go to the feed's own URL for the posting. */
  applyMustUseSourceUrl: boolean;
  /** The sentence to render beside a job card. */
  notice: string;
};

export const ATTRIBUTIONS = {
  ARBEITNOW: {
    name: "Arbeitnow",
    url: "https://www.arbeitnow.com",
    requiresFollowedLink: false,
    applyMustUseSourceUrl: false,
    notice: "Listing from Arbeitnow",
  },
  REMOTIVE: {
    name: "Remotive",
    url: "https://remotive.com",
    requiresFollowedLink: true,
    applyMustUseSourceUrl: true,
    notice: "Listing from Remotive",
  },
  JOBICY: {
    name: "Jobicy",
    url: "https://jobicy.com",
    requiresFollowedLink: true,
    applyMustUseSourceUrl: true,
    notice: "Listing from Jobicy",
  },
  REMOTEOK: {
    name: "Remote OK",
    url: "https://remoteok.com",
    requiresFollowedLink: true,
    applyMustUseSourceUrl: true,
    notice: "Listing from Remote OK",
  },
  /**
   * A posting the user entered by hand in the tracker. There is nothing to
   * credit and no feed to link back to, so every attribution-driven UI has to
   * handle null rather than assuming a source always has terms.
   */
  MANUAL: null,
} as const satisfies Record<JobSource, Attribution | null>;

export function attributionFor(source: JobSource): Attribution | null {
  return ATTRIBUTIONS[source];
}
