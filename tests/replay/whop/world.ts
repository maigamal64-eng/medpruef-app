/**
 * Shared constants of the Kassa replay (extracted from replay.test.ts, a-kassa-renew-early-1122): the
 * production plan ids and the environment the route sees. One copy, so the renew-early cases run under the
 * same flip-set flags as the base suite.
 */
import { TEST_WHOP_V1_SECRET } from "../../unit/helpers/whop-signed";

export const DAY = 86_400_000;
export const PGREST_HOST = "replay-pgrest.invalid";
export const LEGACY_SECRET = "legacy-static-secret-for-replay";

// Production plan ids for the live v1 plans (billing-copy.ts, billing-cadence.ts,
// whop/trial). The four v2 plans are created on Mon 19 Oct: track-A reruns
// with their real ids in KASSA_REPLAY_PLAN_<TIER>; until then stand-ins.
export const PLANS = {
  first_month_19: "plan_redacted8f2b848b",
  first_3mo_27: "plan_redacted145e2752",
  notes_pro_trial: "plan_redactedec56d4df",
  premium_pass_guaranteed: "plan_redacted324decbc",
  flex_month: process.env.KASSA_REPLAY_PLAN_FLEX_MONTH || "plan_redacted2613d0e6",
  sitting_pass: process.env.KASSA_REPLAY_PLAN_SITTING_PASS || "plan_redacted8608555b",
  sitting_pass_90d: process.env.KASSA_REPLAY_PLAN_SITTING_PASS_90D || "plan_REPLAYninetyDayPass",
  half_year: process.env.KASSA_REPLAY_PLAN_HALF_YEAR || "plan_redacted08b8d4b7",
  guarantee_ticket: process.env.KASSA_REPLAY_PLAN_GUARANTEE_TICKET || "plan_redacted0987c28f",
};

/**
 * The whole environment of the run: the runner's shell is cleared to
 * KEEP_ENV first, so no token or switch from the shell reaches the route.
 * Flip set = a-flip-day-runbook flip-config.mjs FLIP_FLAGS (SP1 minimum).
 * Production switches read 16 Oct (vercel env): plain values
 * WHOP_ATOMIC_GRANTS_ENABLED=true, REFERRAL_EXAM_REWARD_ENABLED=true,
 * MENTOR_ENABLED=true; absent in production, so code default here:
 * WHOP_PENDING_REVOKE, WHOP_BUYER_FAIL_CLOSED, WHOP_EXTENSIONS_ENABLED,
 * WHOP_AMOUNT_GUARD (shadow), WHOP_DUNNING_GRACE_DAYS, REDDIT_CAPI_TOKEN.
 * Set in production but encrypted (unread, code default here):
 * TRIAL_REMINDER_EMAILS_ENABLED, MENTOR_PACKAGES_ENABLED,
 * MENTOR_TOPUPS_ENABLED, REFERRAL_EXAM_ACTIVITY_BAR,
 * REFERRAL_EXAM_REWARD_THRESHOLD. Tokens production holds are dummies here
 * (their calls reach the blocked fetch stub).
 */
export const KEEP_ENV = /^(PATH|HOME|TMPDIR|TMP|TEMP|USER|LOGNAME|SHELL|LANG|LC_[A-Z]+|TERM|NODE_ENV|NODE_OPTIONS|VITEST.*|KASSA_REPLAY.*|TEST|CI|FORCE_COLOR|NO_COLOR)$/;
export const FLIP_ENV: Record<string, string> = {
  PRICING_V2_ENABLED: "true",
  RETURNING_PAYER_PRICES_ENABLED: "true",
  REVERSE_TRIAL_SINCE: new Date(Date.now() - DAY).toISOString(),
  REVERSE_TRIAL_ENABLED: "true",
  REVERSE_TRIAL_IP_SALT: "replay-salt",
  REFERRAL_REQUIRE_CARD_TRIAL: "false",
  EMAIL_CONFIRM_ENABLED: "true",
  REMINDER_LINK_SIGNING_SECRET: "[secret]",
  CODE_AT_SIGNUP_ENABLED: "true",
  FIRST_TOUCH_ENABLED: "true",
  TICKET_RENEWAL_ENABLED: "true",
  TICKET_REMINDER_EMAILS_ENABLED: "true",
  HALF_YEAR_AUTO_STOP_ENABLED: "true",
  HALF_YEAR_REMINDER_EMAILS_ENABLED: "true",
  MENTOR_ACCESS_SCOPE: "signed_in",
  MENTOR_HOUSE_GRANTS_SCOPE: "signed_in",
  MENTOR_WELCOME_ENABLED: "true",
  MENTOR_INCLUDED_RAISE_ENABLED: "true",
  MENTOR_CAMPAIGN_CODES_ENABLED: "true",
  REFERRAL_MENTOR_CREDITS_ENABLED: "true",
  REFERRAL_MENTOR_RAISE_ENABLED: "true",
  WHOP_ATOMIC_GRANTS_ENABLED: "true",
  REFERRAL_EXAM_REWARD_ENABLED: "true",
  MENTOR_ENABLED: "true",
  NEXT_PUBLIC_SUPABASE_URL: `http://${PGREST_HOST}`,
  SUPABASE_SERVICE_ROLE_KEY: "replay-service-role",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "replay-anon",
  WHOP_WEBHOOK_SECRET_V1: [secret],
  WHOP_WEBHOOK_SECRET: LEGACY_SECRET,
  WHOP_API_KEY: "replay-whop-key",
  TELEGRAM_BOT_TOKEN: "replay-telegram-token",
  NEXT_PUBLIC_REDDIT_PIXEL_ID: "replay-pixel",
  PAYMENT_EVENTS_SALT: "replay-payment-salt",
  WHOP_PLAN_FIRST_MONTH_19: PLANS.first_month_19,
  WHOP_PLAN_FIRST_3MO_27: PLANS.first_3mo_27,
  WHOP_PLAN_NOTES_TRIAL: PLANS.notes_pro_trial,
  WHOP_PLAN_PREMIUM_PASS: PLANS.premium_pass_guaranteed,
  WHOP_PLAN_FLEX_MONTH: PLANS.flex_month,
  WHOP_PLAN_SITTING_PASS: PLANS.sitting_pass,
  WHOP_PLAN_SITTING_PASS_90D: PLANS.sitting_pass_90d,
  WHOP_PLAN_HALF_YEAR: PLANS.half_year,
  WHOP_PLAN_GUARANTEE_TICKET: PLANS.guarantee_ticket,
};

