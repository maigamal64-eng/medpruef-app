/**
 * a-chat-credits ([name], 30 Dec 2026): paying learners get the better model first, and one message takes at
 * most 5 credits from them; the house pays the rest. Free learners stay on today's model and rule.
 *
 * Who pays: paid access now (isPaidAccess, the app-wide definition). It also covers accounts that never paid:
 *   the 3-day trial (with or without a card) and a seed seat   not paying: today's model
 *   an admin (the team)                                        paid model
 *   Pro given by hand or as a referral reward                  paid model: real paid access, no trial. The Grant
 *                                                              action writes no row, also for a learner who paid
 *                                                              outside Whop, so it cannot be told apart.
 *
 * configForMessage is the ONE decision, taken once per message on the server. Its result carries the model and
 * the cap into the hold, every call, the booking, the admission and /api/mentor/usage; when the rule does not
 * apply it is the very config that went in.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isActiveUnexpired, rowHasPositivePayment, type SubscriptionLike } from "@/lib/admin/money-rules";
import { getModelSpec } from "@/lib/ai/pricing";
import { isSeatRow } from "@/lib/seed-seats";
import { MENTOR_MESSAGE_CAP_MICRO, type MentorConfig } from "./config";
import { isTrialSub } from "./credits/included";

export interface PaidRuleAccount {
  userId: string;
  /** isPaidAccess of this account. */
  paidAccess: boolean;
  /** Does the paid access come only from a trial or a seed seat? Asked only while the switch is on. Missing = not known. */
  trialOnly?: () => Promise<boolean>;
}

/** The config of one message. An unreadable answer keeps today's model and rule (reported, never guessed). */
export async function configForMessage(config: MentorConfig, account: PaidRuleAccount, onError?: (err: unknown) => void): Promise<MentorConfig> {
  const model = config.modelPaid;
  if (config.paidModelEnabled !== true || !account.paidAccess || !account.trialOnly) return config;
  if (!model || getModelSpec(model) === null) return config;
  if (config.paidModelUserIds && !config.paidModelUserIds.includes(account.userId.toLowerCase())) return config;
  try {
    if (await account.trialOnly()) return config;
  } catch (err) {
    onError?.(err);
    return config;
  }
  return { ...config, modelDefault: model, messageCapMicro: MENTOR_MESSAGE_CAP_MICRO };
}

type AccessRow = SubscriptionLike & { started_at: string | null };

function freeRow(row: AccessRow): boolean {
  return !rowHasPositivePayment(row) && (isSeatRow(row) || isTrialSub({ ...row, id: row.id ?? "" }));
}

/**
 * Every running subscriptions row is a trial or a seat, and Pro does not run past them (an open or later end
 * is Pro on top of the trial). No running row at all is Pro given by hand or as a reward: not a trial.
 */
export function trialOnlyAccess(rows: readonly AccessRow[], tierExpiresAt: string | null, now: Date): boolean {
  const live = rows.filter((r) => isActiveUnexpired(r, now));
  if (live.length === 0 || !live.every(freeRow)) return false;
  if (tierExpiresAt === null) return false;
  const end = Math.max(...live.map((r) => (r.expires_at ? Date.parse(r.expires_at) : Number.POSITIVE_INFINITY)));
  return Date.parse(tierExpiresAt) <= end + 60_000;
}

/** Reads the account's running rows. Throws on a database error (configForMessage then keeps today's rule). */
export async function readTrialOnlyAccess(
  db: Pick<SupabaseClient, "from">,
  account: { userId: string; role: string; tier: string; tierExpiresAt: string | null },
  now: Date = new Date(),
): Promise<boolean> {
  if (account.role === "admin" || account.tier === "admin") return false;
  const { data, error } = await db.from("subscriptions")
    .select("id, user_id, tier, status, payment_provider, amount_cents, provider_payment_id, granted_payment_ids, started_at, expires_at")
    .eq("user_id", account.userId).eq("status", "active").limit(50);
  if (error) throw new Error(`mentor paid rule: subscriptions read failed: ${error.code ?? "unknown"}`);
  return trialOnlyAccess((data ?? []) as AccessRow[], account.tierExpiresAt, now);
}
