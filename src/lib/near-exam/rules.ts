/**
 * The exam pass where a learner with a near exam meets the price
 * (a-near-exam-pass-0102). Replaces the November line on the mock-exam wall
 * and reads the account the same way: users.exam_date must be a row of
 * OFFICIAL_SITTINGS for the bank on screen, with a confirmed window and a
 * first day after today (Vienna). Anything else is "none" and the wall stays
 * as it was.
 *
 *   near_pass  the sitting is 1 to 90 days away, the pass is on sale and one
 *              pass payment reaches the end of the sitting (sittingFit counts
 *              the charges): sitting, pass, monthly total.
 *   fit        more than 90 days away (or the first pass renewal would fall
 *              before the sitting is over): the existing plan-fit sentence.
 *              Within 90 days without a pass on sale: sitting and monthly.
 *   ask        no date saved and the bank has an upcoming official sitting:
 *              the existing ask line.
 *
 * Every total, charge and plan name comes from sittingFit and price-facts,
 * every date from the calendar. No second fit calculation, no window. Pure.
 */
import { OFFICIAL_KEYS_BY_BANK, OFFICIAL_SITTINGS, asPuypExamType, daysUntilViennaDate, viennaToday, type OfficialSitting, type PuypExamType } from "@/lib/exam-dates";
import { daysLeftText, formatOfficialDate, formatSittingWhen, joinList, shortExamName } from "@/lib/i18n-dates";
import { isoDayOf } from "@/lib/journey/moments";
import { billingAmount } from "@/lib/billing-copy";
import { fill, sittingLinkCopy } from "@/lib/sitting-link/copy";
import { A1_ASK_LINE } from "@/lib/free-empty-sitting/copy";
import { FREE_EMPTY_ASK_HREF } from "@/lib/free-empty-sitting";
import { FLEX_CYCLE_DAYS, HALF_YEAR_CYCLE_DAYS, PASS_CYCLE_DAYS, passFit, sittingCoveredFrom, sittingFit, type SittingFit } from "@/lib/pricing-v2/fit";
import { planName, planPrice } from "@/lib/pricing-v2/price-facts";
import type { V2Readiness } from "@/lib/pricing-v2/readiness";
import type { V2Tier } from "@/lib/pricing-v2/offer";
import type { RenewalState } from "@/lib/renewal-state";
import { subscriptionBillingState, type SubscriptionCardSnapshot } from "@/lib/subscription-display";
import { NEAR_EXAM_COPY, nearExamLang, type NearExamLang } from "./copy";
import { NEAR_EXAM_NONE, daysBucket, type NearExamGate, type NearExamLine } from "./contract";

/** "Near": the span one pass payment is sold for. */
export const NEAR_EXAM_DAYS_MAX = PASS_CYCLE_DAYS;

const CYCLE_DAYS: Record<V2Tier, number | null> = {
  flex_month: FLEX_CYCLE_DAYS,
  sitting_pass: PASS_CYCLE_DAYS,
  half_year: HALF_YEAR_CYCLE_DAYS,
  guarantee_ticket: null,
};

interface OwnSitting {
  bank: PuypExamType;
  rows: readonly OfficialSitting[];
  date: string;
  lastDay: string;
  /** Whole Vienna days to the first day, at least 1. */
  days: number;
}

function bankRows(bank: PuypExamType, sittings: readonly OfficialSitting[]): OfficialSitting[] {
  const keys = OFFICIAL_KEYS_BY_BANK[bank];
  return sittings.filter((s) => keys.includes(s.exam_key));
}

/** The learner's saved date as an official sitting of this bank that has not started, or null. */
function ownSitting(bank: PuypExamType, examDate: string | null, now: Date, sittings: readonly OfficialSitting[]): OwnSitting | null {
  const day = isoDayOf(examDate);
  if (!day) return null;
  const rows = bankRows(bank, sittings).filter((s) => s.date === day);
  if (rows.length === 0 || rows.some((s) => s.window_unconfirmed)) return null;
  const days = daysUntilViennaDate(day, now);
  if (days < 1) return null;
  return { bank, rows, date: day, lastDay: rows[0].date_end ?? day, days };
}

/** "Stichprobentest Innsbruck, 3. Februar 2027"; two exams on one date are both named. */
function sittingText(own: OwnSitting, lang: NearExamLang): string {
  const oneExam = own.rows.every((r) => r.exam_key === own.rows[0].exam_key);
  const exam = oneExam ? own.rows[0].learner_label[lang] : joinList(own.rows.map((r) => shortExamName(r, lang)), lang);
  return `${exam}, ${formatSittingWhen(own.rows[0], lang)}`;
}

function passFacts(lang: NearExamLang) {
  return { plan: planName("sitting_pass", lang), price: planPrice("sitting_pass", lang), days: PASS_CYCLE_DAYS };
}

function monthlyLine(fit: SittingFit, lang: NearExamLang): string {
  const { charges, totalCents } = fit.plans.flex_month;
  const copy = NEAR_EXAM_COPY[lang];
  return fill(charges === 1 ? copy.monthlyOne : copy.monthlyMany, { plan: planName("flex_month", lang), days: FLEX_CYCLE_DAYS, n: charges, total: billingAmount(totalCents, lang) });
}

/** The marked plan, its total and whether it renews. */
function fitLines(sitting: string, fit: SittingFit, input: Pick<NearExamInput, "ready" | "onlyCurrentPlans">, lang: NearExamLang): string[] {
  const copy = NEAR_EXAM_COPY[lang];
  const tier = fit.recommended;
  const total = fit.plans[tier].totalCents;
  // The existing sentence says "lowest cost". Not true when sittingFit marks a plan that costs a little more for
  // fewer charges, and not known for an earlier payer, who may still book the two old plans (returning-payer.ts).
  const lowest = input.onlyCurrentPlans && Object.values(fit.plans).every((p) => !input.ready[p.tier] || p.totalCents >= total);
  const sentence = fill(lowest ? sittingLinkCopy(lang).fitLine : copy.fitNeutral, { plan: planName(tier, lang), total: billingAmount(total, lang) });
  const cycle = CYCLE_DAYS[tier];
  return [fill(copy.sittingFar, { sitting, fit: sentence }), cycle === null ? copy.fitOneTime : fill(tier === "half_year" ? copy.fitRenewsHalfYear : copy.fitRenews, { days: cycle })];
}

export interface NearExamInput {
  now: Date;
  lang: string;
  gate: NearExamGate;
  /** The bank of the wall. */
  bank: string | null;
  /** users.exam_date (YYYY-MM-DD or a timestamp), null when none is saved. */
  examDate: string | null;
  /** The v2 offer is on (pricingV2Enabled); the old offer has neither plan. */
  v2: boolean;
  guard: boolean;
  ready: V2Readiness;
  /** Proven that this account cannot book the old returning-payer plans; false when unknown. */
  onlyCurrentPlans: boolean;
  sittings?: readonly OfficialSitting[];
}

export function nearExamLine(input: NearExamInput): NearExamLine {
  const sittings = input.sittings ?? OFFICIAL_SITTINGS;
  const bank = asPuypExamType(input.bank);
  if (!bank || !input.v2) return NEAR_EXAM_NONE;
  const lang = nearExamLang(input.lang);
  const copy = NEAR_EXAM_COPY[lang];

  if (!input.examDate) {
    const today = viennaToday(input.now);
    if (!bankRows(bank, sittings).some((s) => s.date > today)) return NEAR_EXAM_NONE;
    const ask = A1_ASK_LINE[lang];
    return { state: "ask", kind: "ask", days: "none", lines: [ask.body], cta: { label: ask.cta, href: FREE_EMPTY_ASK_HREF } };
  }

  const own = ownSitting(bank, input.examDate, input.now, sittings);
  if (!own) return NEAR_EXAM_NONE;
  const fit = sittingFit({ date: own.date, lastDay: own.lastDay }, input.now, { guard: input.guard, ready: input.ready });
  const sitting = sittingText(own, lang);
  const near = own.days <= NEAR_EXAM_DAYS_MAX;
  const passReaches = fit.plans.sitting_pass.charges === 1;
  const first = fill(copy.sittingNear, { sitting, left: daysLeftText(own.date, lang, input.now) });
  const passLine = near && passReaches && input.ready.sitting_pass;
  const lines = passLine
    ? [first, fill(copy.pass, passFacts(lang)), monthlyLine(fit, lang)]
    : near && !input.ready.sitting_pass
      ? [first, monthlyLine(fit, lang)]
      : fitLines(sitting, fit, input, lang);
  const q = new URLSearchParams({ gate: input.gate, bank, sitting: own.date, sitting_end: own.lastDay });
  return { state: "sitting", kind: passLine ? "near_pass" : "fit", days: daysBucket(own.days), lines, cta: { label: copy.ctaPlans, href: `/pricing?${q.toString()}` } };
}

export type RunningPlan = Pick<SubscriptionCardSnapshot,
  "status" | "provider_status" | "provider_state_verified" | "billing_cadence" | "access_active" | "cancel_at_period_end" |
  "expires_at" | "subscription_expires_at" | "next_charge_at" | "paid_period_ends_at">;

/**
 * When the access ends if the learner cancels now (or has cancelled), or null
 * when the running system cannot say it. Whop ends a cancelled membership at
 * the end of the paid period and the webhook ends the access with it. Our own
 * end date adds calendar months and can be days later, so it never counts
 * alone: without Whop's date (a cancelled plan other than a renewing pass
 * carries none) the answer is null. So it is for several renewing plans, a
 * plan Whop did not confirm, an overdue payment and access that outlasts the
 * plan.
 */
export function runningAccessEnd(sub: RunningPlan, renewal: { state: RenewalState; renewing: number; unknownRows: boolean }): string | null {
  if (!sub.provider_state_verified || sub.billing_cadence !== "auto_renews" || !sub.access_active || renewal.unknownRows) return null;
  const state = subscriptionBillingState({ ...sub, is_trial: false } as SubscriptionCardSnapshot);
  const cancelled = state === "cancelled" && renewal.state === "cancelled";
  if (!cancelled && !(state === "active" && renewal.state === "renews" && renewal.renewing === 1)) return null;
  const own = Date.parse(sub.expires_at ?? "");
  const row = Date.parse(sub.subscription_expires_at ?? "");
  if (!Number.isFinite(own) || !Number.isFinite(row) || Math.abs(own - row) > 60_000) return null;
  const paid = Date.parse((cancelled ? sub.paid_period_ends_at : sub.next_charge_at) ?? "");
  return Number.isFinite(paid) ? new Date(Math.min(own, paid)).toISOString() : null;
}

export interface NearExamCancelInput {
  now: Date;
  /** users.active_exam. */
  bank: string | null;
  examDate: string | null;
  /** runningAccessEnd(). */
  accessEndsAt: string | null;
  v2: boolean;
  ready: V2Readiness;
  sittings?: readonly OfficialSitting[];
}

/**
 * The one line after the steps to cancel, in both languages, or null. It says
 * only what is possible after the running access ends: a learner whose plan
 * still renews cannot book the pass in the app.
 */
export function nearExamCancelLine(input: NearExamCancelInput): Record<NearExamLang, string> | null {
  const bank = asPuypExamType(input.bank);
  const end = new Date(input.accessEndsAt ?? NaN);
  if (!bank || !Number.isFinite(end.getTime()) || end.getTime() <= input.now.getTime()) return null;
  const own = ownSitting(bank, input.examDate, input.now, input.sittings ?? OFFICIAL_SITTINGS);
  if (!own) return null;
  const say = (key: "cancelThenPass" | "cancelCovered") => {
    const line = (lang: NearExamLang) => fill(NEAR_EXAM_COPY[lang][key], { ...passFacts(lang), end: formatOfficialDate(viennaToday(end), lang), sitting: sittingText(own, lang) });
    return { de: line("de"), en: line("en") };
  };
  if (end.getTime() >= sittingCoveredFrom(own.lastDay).getTime()) return say("cancelCovered");
  const gap = daysUntilViennaDate(own.date, end);
  if (!input.v2 || !input.ready.sitting_pass || gap < 1 || gap > NEAR_EXAM_DAYS_MAX) return null;
  return passFit({ date: own.date, lastDay: own.lastDay }, end).charges === 1 ? say("cancelThenPass") : null;
}
