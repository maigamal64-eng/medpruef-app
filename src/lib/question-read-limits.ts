/**
 * Volume limits on reading question rows (a-trial-read-limit-1217, review
 * a-free-bulk-read-review-1217 M1 and L4).
 *
 * GET /api/questions had no volume limit at all, and its `ids` mode returned up
 * to 500 full rows per call, so a 3-day card-trial account could walk the whole
 * paid bank in minutes. Two bounds, both sized from the app's own request
 * pattern:
 *
 *   QUESTIONS_IDS_MAX     rows per explicit-ids call, non-admin callers. The
 *                         biggest real caller is a bookmarks-only or flagged
 *                         exam; the route's own pages are 200 rows
 *                         (get_study_question_ids, open mistakes), and
 *                         src/app/progress/page.tsx asks for 50. Admin is exempt.
 *   QUESTIONS_USER_LIMIT  calls per minute per signed-in account. A quiz fetches
 *                         one batch per few answers, the exam builder adds a
 *                         debounced countOnly per filter change: a few per
 *                         second at the very most. 240 a minute is 4 a second.
 *   QUESTIONS_IP_LIMIT    calls per minute per IP (guests, and a shared school
 *                         or hospital network, so well above the account bound).
 *
 * The limiter is the in-memory one in src/lib/rate-limit.ts (per function
 * instance, best effort), the same as /api/offline/questions.
 */
export const QUESTIONS_IDS_MAX = 200;
export const QUESTIONS_USER_LIMIT = { limit: 240, windowMs: 60_000 } as const;
export const QUESTIONS_IP_LIMIT = { limit: 600, windowMs: 60_000 } as const;

export const QUESTIONS_RATE_LIMITED = "QUESTIONS_RATE_LIMITED";

/** German and English message of the 429, for the client to show. */
export const QUESTIONS_RATE_LIMITED_MESSAGE = {
  de: "Zu viele Anfragen in kurzer Zeit. Bitte warte einen Moment und versuche es erneut.",
  en: "Too many requests in a short time. Please wait a moment and try again.",
} as const;

/** Explicit ids a non-admin caller may read in one call: the first QUESTIONS_IDS_MAX. */
export function capQuestionIds(ids: number[], isAdmin: boolean): number[] {
  return isAdmin || ids.length <= QUESTIONS_IDS_MAX ? ids : ids.slice(0, QUESTIONS_IDS_MAX);
}
