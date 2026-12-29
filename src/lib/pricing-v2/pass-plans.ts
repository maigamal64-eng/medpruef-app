/**
 * The two Whop plans behind the Sitting Pass (a-pruefungspass-renew, [name]
 * 20 Dec 2026: every plan except the Guarantee Ticket renews).
 *
 *   WHOP_PLAN_SITTING_PASS_90D  59 EUR every 90 days until cancelled at Whop;
 *                               the only plan checkout sells
 *   WHOP_PLAN_SITTING_PASS      the old one-time plan: no longer sold, still
 *                               mapped and one-time for the buyer who has it.
 *                               Its id is also a literal, so that buyer stays
 *                               one-time whatever happens to the env.
 *
 * Pure (env in, ids out); the envs are server-only.
 */
type Env = Record<string, string | undefined>;

const OLD_ONE_TIME_PLAN_ID = "plan_bSCZfSHBD93ss";

/**
 * Access per payment on the renewing plan: the 90 billed days plus one, so
 * access never ends before Whop's next charge lands. Days, not 3 calendar
 * months, which are 89 days across a February.
 */
export const PASS_RENEWING_WINDOW_DAYS = 91;

/** Plan ids whose payments keep the one-time rule (end = the day after the sitting). */
export function SITTING_PASS_ONE_TIME_PLAN_IDS(env: Env = process.env): ReadonlySet<string> {
  const old = env.WHOP_PLAN_SITTING_PASS?.trim();
  return new Set(old ? [OLD_ONE_TIME_PLAN_ID, old] : [OLD_ONE_TIME_PLAN_ID]);
}

/** The renewing plan id, or null while its env is unset, blank or names a one-time plan. */
export function sittingPassRenewingPlanId(env: Env = process.env): string | null {
  const id = env.WHOP_PLAN_SITTING_PASS_90D?.trim();
  return id && !SITTING_PASS_ONE_TIME_PLAN_IDS(env).has(id) ? id : null;
}
