/**
 * The one question on Home for a learner who never decided about news by
 * email (a-optin-live-0102). Pure rules; the route reads, the card shows.
 *
 * Asked: at least 10 answered questions, an address that has not bounced, no
 * decision on record and no active do-not-email row of any kind for the account
 * or its address (someone who said stop is not asked again). Not asked on a
 * failed read, and not before the consent columns exist.
 *
 * Either answer is a stored decision and ends the question for good. Without
 * an answer there are at most two showings ever: a showing ends when the
 * learner closes the card, or by itself after 7 days, and 30 days pass before
 * the second one. The showings live in user_events, so they hold on every
 * device and need no new column.
 */
export const ASK_MIN_ANSWERED = 10;
export const ASK_MAX_SHOWINGS = 2;
export const ASK_SHOWN_EVENT = "marketing_consent_ask_shown";
export const ASK_CLOSED_EVENT = "marketing_consent_ask_closed";
const DAY_MS = 86_400_000;
const SHOWING_MS = 7 * DAY_MS;
export const ASK_REST_MS = 30 * DAY_MS;

export interface AskEvent { event_type: string; created_at: string }
/** running: the current showing goes on. start: a new one may begin. rest: later. done: never again. */
export type AskPhase = "start" | "running" | "rest" | "done";

export function askHistory(events: readonly AskEvent[], now: Date): AskPhase {
  const nowMs = now.getTime();
  let showings = 0;
  let end = -Infinity;
  const times = events
    .map((e) => ({ shown: e.event_type === ASK_SHOWN_EVENT, at: Date.parse(e.created_at) }))
    .sort((a, b) => a.at - b.at);
  for (const { shown, at } of times) {
    // An unreadable time is one more showing: fewer questions, never more.
    if (!Number.isFinite(at)) { if (shown) showings++; continue; }
    if (shown && at > end) { showings++; end = at + SHOWING_MS; }
    else if (!shown && at <= end) end = at;
  }
  if (showings === 0) return "start";
  if (nowMs < end) return "running";
  if (showings >= ASK_MAX_SHOWINGS) return "done";
  return nowMs >= end + ASK_REST_MS ? "start" : "rest";
}
