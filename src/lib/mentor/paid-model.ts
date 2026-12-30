/**
 * a-chat-credits ([name], 30 Dec 2026): paying learners get the better model first, and one message takes at
 * most 5 credits from them; the house pays the rest. Free learners stay on today's model and rule.
 *
 * Who pays: paid access now (isPaidAccess) that a captured payment covers: a running row, or a cancelled one
 *   still inside its paid time, with money on it (rowHasPositivePayment).
 *   Not paying, so today's model: a trial with or without a card, a seed seat, Pro given by hand without a
 *   payment on the row, a referral reward, and the team.
 *   The team tests through MENTOR_PAID_MODEL_USER_IDS: an account named there needs paid access, no payment.
 *
 * configForMessage is the ONE decision, taken once per message on the server. Its result carries the model and
 * the cap into the hold, every call, the booking, the admission and /api/mentor/usage; when the rule does not
 * apply it is the very config that went in.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { rowHasPositivePayment, type SubscriptionLike } from "@/lib/admin/money-rules";
import { getModelSpec } from "@/lib/ai/pricing";
import { MENTOR_MESSAGE_CAP_MICRO, type MentorConfig } from "./config";

export interface PaidRuleAccount {
  userId: string;
  /** isPaidAccess of this account. */
  paidAccess: boolean;
  /** Does a captured payment cover the access? Asked only while the switch is on. Missing = not known. */
  paying?: () => Promise<boolean>;
}

/** The config of one message. An unreadable answer keeps today's model and rule (reported, never guessed). */
export async function configForMessage(config: MentorConfig, account: PaidRuleAccount, onError?: (err: unknown) => void): Promise<MentorConfig> {
  const model = config.modelPaid;
  if (config.paidModelEnabled !== true || !account.paidAccess || !account.paying) return config;
  if (!model || getModelSpec(model) === null) return config;
  const named = config.paidModelUserIds?.includes(account.userId.toLowerCase()) ?? false;
  if (config.paidModelUserIds && !named) return config;
  try {
    if (!named && !(await account.paying())) return config;
  } catch (err) {
    onError?.(err);
    return config;
  }
  return { ...config, modelDefault: model, messageCapMicro: MENTOR_MESSAGE_CAP_MICRO };
}

/** Statuses whose paid time can still run: a cancelled membership keeps Pro to its paid end. */
const PAID_TIME_STATUSES = ["active", "cancelled"];

/** True when a row with money on it covers the account now. A cancelled row counts only with an end still ahead. */
export function paidTimeRunning(rows: readonly SubscriptionLike[], now: Date): boolean {
  return rows.some((r) => {
    if (!PAID_TIME_STATUSES.includes(r.status ?? "") || !rowHasPositivePayment(r)) return false;
    if (!r.expires_at) return r.status === "active";
    return Date.parse(r.expires_at) > now.getTime();
  });
}

/** Reads the account's rows. Throws on a database error (configForMessage then keeps today's rule). */
export async function readPaying(db: Pick<SupabaseClient, "from">, userId: string, now: Date = new Date()): Promise<boolean> {
  const { data, error } = await db.from("subscriptions")
    .select("id, user_id, tier, status, payment_provider, amount_cents, provider_payment_id, granted_payment_ids, expires_at")
    .eq("user_id", userId).in("status", PAID_TIME_STATUSES).order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(`mentor paid rule: subscriptions read failed: ${error.code ?? "unknown"}`);
  return paidTimeRunning((data ?? []) as SubscriptionLike[], now);
}
