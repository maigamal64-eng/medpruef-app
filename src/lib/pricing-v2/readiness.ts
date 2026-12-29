/**
 * Never sell a promise the running system cannot keep (a-pricing-v2).
 *
 *   6 months  is sold only while the renewal stop after the exam date runs
 *             for real (HALF_YEAR_AUTO_STOP_ENABLED with
 *             HALF_YEAR_AUTO_STOP_DRY_RUN=false) and the 7-day reminder is on
 *             (HALF_YEAR_REMINDER_EMAILS_ENABLED); its card says both.
 *   Ticket    is sold only while the renewal-on-proof flow is on
 *             (TICKET_RENEWAL_ENABLED) with its 30-day reminder
 *             (TICKET_REMINDER_EMAILS_ENABLED) and a ticket holder really receives the
 *             included Mentor credits: the mentor masters on, a scope that
 *             admits paid accounts (MENTOR_ACCESS_SCOPE paid or signed_in)
 *             and the raised Cohort amount (MENTOR_INCLUDED_RAISE_ENABLED,
 *             400 credits). Ticket rows get their included grant even while
 *             MENTOR_HOUSE_GRANTS_SCOPE stays allowlist-only
 *             (ticketOnlyHouseGrants, src/lib/mentor/access.ts), so selling
 *             the ticket never turns on included credits for other plans.
 *   Sitting   is sold only while WHOP_PLAN_SITTING_PASS_90D names a plan that
 *   Pass      is not the old one-time one: its copy says it renews. To stop
 *             the sale set SITTING_PASS_SALE_STOPPED=true, never unset the plan.
 * Monthly needs nothing beyond PRICING_V2_ENABLED and its Whop plan id.
 *
 * Checkout refuses an unready plan (PLAN_NOT_READY); the page shows the card
 * with a "not available yet" note instead of a button. Pure.
 */
import { halfYearAutoStopDryRun, halfYearAutoStopEnabled, halfYearReminderEmailsEnabled, ticketReminderEmailsEnabled, ticketRenewalEnabled } from "./flag";
import type { V2Tier } from "./offer";
import { sittingPassRenewingPlanId } from "./pass-plans";

type Env = Record<string, string | undefined>;

/**
 * a-pricing-v2-fit: the renewal guard (renewal-guard.ts) rides on the same
 * live Whop stop as stopDue, so it runs exactly when that stop is live.
 */
export function halfYearGuardLive(env: Env = process.env): boolean {
  return halfYearAutoStopEnabled(env) && !halfYearAutoStopDryRun(env);
}

export function halfYearReady(env: Env = process.env): boolean {
  return halfYearAutoStopEnabled(env) && !halfYearAutoStopDryRun(env) && halfYearReminderEmailsEnabled(env);
}

export function ticketMentorReady(env: Env = process.env): boolean {
  const scope = (env.MENTOR_ACCESS_SCOPE ?? "").trim();
  return env.AI_FEATURES_ENABLED === "true" && env.MENTOR_ENABLED === "true" &&
    (scope === "paid" || scope === "signed_in") &&
    env.MENTOR_INCLUDED_RAISE_ENABLED === "true";
}

export function ticketReady(env: Env = process.env): boolean {
  // The terms promise a mail 30 days before the end: no promise without a sender.
  return ticketRenewalEnabled(env) && ticketReminderEmailsEnabled(env) && ticketMentorReady(env);
}

/**
 * a-pruefungspass-renew: fails closed when the env is unset, blank or the old one-time plan.
 * SITTING_PASS_SALE_STOPPED=true ends the sale alone. The plan id stays set: it is the
 * only thing that recognises a renewal payment, so it is never removed to stop selling.
 */
export function sittingPassReady(env: Env = process.env): boolean {
  if ((env.SITTING_PASS_SALE_STOPPED ?? "").trim().toLowerCase() === "true") return false;
  return sittingPassRenewingPlanId(env) !== null;
}

export function v2PlanReady(tier: V2Tier, env: Env = process.env): boolean {
  if (tier === "sitting_pass") return sittingPassReady(env);
  if (tier === "half_year") return halfYearReady(env);
  if (tier === "guarantee_ticket") return ticketReady(env);
  return true;
}

export type V2Readiness = Record<V2Tier, boolean>;

export function v2Readiness(env: Env = process.env): V2Readiness {
  return {
    flex_month: true,
    sitting_pass: sittingPassReady(env),
    half_year: halfYearReady(env),
    guarantee_ticket: ticketReady(env),
  };
}
