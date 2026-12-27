/**
 * assistant-1225 (SPEC section 2, `way`): how a learner can get a new AI answer on the card.
 *
 *   chat     Pro access: the card answers in place (/api/ai-chat).
 *   credits  the mentor is open for them and their live lots reach the bar of a new message, or they would be given the
 *            welcome lot by their next mentor request.
 *   confirm  they would be given the welcome lot after confirming their mail, and the confirmation line
 *            can be shown to them (step on, account inside its window, a mail address on the account).
 *   none     everything else.
 *
 * Reads only: nothing is granted here (the mentor's own routes grant). Pro costs no read, a learner
 * with a live lot one; only an account without any lot takes the welcome reads. The rules have their
 * owners: access.ts (who may open the mentor), wallet.ts decideWelcome (the welcome lot and its monthly
 * room). Every read error propagates (the route answers "none").
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isPaidAccess, type GuardSuccess } from "@/lib/auth-guard";
import { emailConfirmEnabled, EMAIL_CONFIRM_WINDOW_DAYS } from "@/lib/email-confirm/flag";
import { decideMentorAdmission, houseGrantsAllowed } from "@/lib/mentor/access";
import { mentorBetaAllowed } from "@/lib/mentor/beta";
import { MENTOR_DB_FLAG_KEY, readMentorConfig } from "@/lib/mentor/config";
import { readFreeCreditConfig } from "@/lib/mentor/credits/free-credits";
import { isVerifiedAccount, type EntitlementUser } from "@/lib/mentor/credits/included";
import { decideWelcome, welcomeEligible } from "@/lib/mentor/credits/wallet";
import type { AiHelpWay } from "./contract";
import type { FlagRead } from "./flags";

const DAY_MS = 86_400_000;

interface LotRow { source: string; granted_micro: number | string; spent_micro: number | string; clawed_back_micro: number | string | null }

/**
 * Credit an explanation can spend. The free taste pays for deadlines and rules only (MUX-20 A). A message
 * starts only at the admission bar (MUX-23), so spending always leaves a rest below it: that rest is no
 * way. Without the number anything left counts, as in computeUsageState.
 */
function spendable(lots: readonly LotRow[], admitMinMicro: () => number | null): boolean {
  const left = lots.filter((l) => l.source !== "free_taste")
    .reduce((sum, l) => sum + Math.max(0, Number(l.granted_micro) - Number(l.spent_micro) - Number(l.clawed_back_micro ?? 0)), 0);
  if (left <= 0) return false;
  let bar: number | null = null;
  try { bar = admitMinMicro(); } catch { /* the bar cannot be computed: anything left counts */ }
  return left >= (bar ?? 1);
}

export async function readAiHelpWay(db: SupabaseClient, guard: GuardSuccess, flag: FlagRead, admitMinMicro: () => number | null, now: Date = new Date()): Promise<AiHelpWay> {
  if (isPaidAccess(guard)) return "chat";
  const { userId } = guard;
  const config = readMentorConfig();
  if (!config.aiFeaturesEnabled || !config.enabled || !(await flag(MENTOR_DB_FLAG_KEY, userId))) return "none";

  const iso = now.toISOString();
  const { data, error } = await db.from("ai_credit_lot").select("source, granted_micro, spent_micro, clawed_back_micro")
    .eq("user_id", userId).eq("status", "live").lte("starts_at", iso).gt("expires_at", iso);
  if (error) throw new Error(`ai help lot read failed: ${error.code ?? "unknown"}`);
  const lots = (data ?? []) as LotRow[];

  // The scope is asked first: it needs no further read, the allowlist one.
  const scopeVia = await decideMentorAdmission({
    scope: config.accessScope,
    packagesEnabled: config.packagesEnabled,
    userId,
    allowlisted: async () => false,
    reads: { paidAccess: async () => false, holdsLiveLot: async () => lots.length > 0 },
  });
  const allowlisted = () => mentorBetaAllowed(db, userId, config.betaUserIds, { throwOnError: true });
  if (spendable(lots, admitMinMicro)) return scopeVia || (await allowlisted()) ? "credits" : "none";

  const credits = readFreeCreditConfig();
  if (!credits.welcomeEnabled) return "none";
  if (!houseGrantsAllowed(credits.houseGrantsScope, scopeVia) && !(await allowlisted())) return "none";

  const account = await db.from("users").select("id, role, tier, tier_expires_at, email, email_verified_at, telegram_id, is_banned").eq("id", userId).maybeSingle();
  if (account.error) throw new Error(`ai help account read failed: ${account.error.code ?? "unknown"}`);
  const user = account.data as (EntitlementUser & { email: string | null }) | null;
  if (!user) return "none";
  // Asked as if the mail were confirmed: no lot then means no lot either way.
  if (!(await decideWelcome(db, { ...user, email_verified_at: iso }, credits, now, { quiet: true }))) return "none";
  if (isVerifiedAccount(user)) return "credits";
  const answers = await db.from("answer_history").select("question_id").eq("user_id", userId).limit(200);
  if (answers.error) throw new Error(`ai help activity read failed: ${answers.error.code ?? "unknown"}`);
  const distinct = new Set(((answers.data ?? []) as Array<{ question_id: number | null }>).map((r) => r.question_id).filter((q) => q !== null)).size;
  if (welcomeEligible(user, distinct, credits.welcomeMinQuestions)) return "credits";
  const created = Date.parse(guard.profile?.createdAt ?? "");
  const young = Number.isFinite(created) && created >= now.getTime() - EMAIL_CONFIRM_WINDOW_DAYS * DAY_MS;
  return emailConfirmEnabled() && !!user.email && young ? "confirm" : "none";
}
