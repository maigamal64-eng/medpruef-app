import { FREE_TIER, REFUND, TIERS } from "./content-truth";
import { MENTOR_GRACE_DAYS, MENTOR_LADDER } from "./mentor-public/ladder";
import { pricingV2Enabled, reverseTrialCopyEnabled } from "./pricing-v2/flag";
import { REVERSE_TRIAL_DAYS } from "./pricing-v2/constants";
import { halfYearReady } from "./pricing-v2/readiness";
import { CARD_TRIAL_DAYS, cardTrialCopyEnabled } from "./card-trial";
/**
 * Billing-truth copy: the ONE place that states which paid plans renew
 * and how to cancel. Used by /terms, /faq (visible + FAQ JSON-LD),
 * /pricing, /settings and the expiry reminder email, so the renewal claim
 * can never drift between surfaces again (audit MP-TRUTH-01/02/19).
 *
 * Facts (owner: MEDPRUF-SOT.md section 2, verified against the live Whop
 * plans 2026-10-02):
 *   - Monthly  plan_redacted8f2b848b : 19 EUR, renews every 30 days
 *   - Quarterly plan_redacted145e2752 : 49 EUR, renews every 90 days
 *   - Exam Cohort plan_redacted324decbc : 129 EUR, ONE-TIME, 6 months
 *   - Pro trial plan_redactedec56d4df : 7 days, 0 EUR today, then 19 EUR/month
 *   - 3-day Pro trial WHOP_PLAN_FLEX_TRIAL (a-card-trial-build-1024): 3 days,
 *     0 EUR today, then 24 EUR every 30 days (CARD_TRIAL_ENABLED)
 * Legacy one-time 19/49 plans exist for grandfathered buyers only.
 *
 * Customers manage and cancel at Whop (buyer side). No em dashes.
 */

export type BillingLang = "de" | "en";

/**
 * The Whop plans listed above that renew automatically (monthly, quarterly,
 * and the trial that converts to monthly). Data, not copy: read by
 * src/lib/billing-cadence.ts so the renewal banner and the reminder cron
 * never offer a second plan to someone whose plan already renews.
 * Any other plan id (the Exam Cohort, the legacy one-time 19/49 plans) is
 * treated as one-time.
 */
export const AUTO_RENEWING_WHOP_PLAN_IDS: ReadonlySet<string> = new Set([
  "plan_redacted8f2b848b", // Monthly, 19 EUR every 30 days
  "plan_redacted145e2752", // Quarterly, 49 EUR every 90 days
  "plan_redactedec56d4df", // Pro trial, then 19 EUR every 30 days
  // Offer v2 (a-pricing-v2): the plan ids are created by
  // scripts/whop/create-v2-plans.ts and set as env, so they are read here
  // (server only; on the client these envs are undefined and add nothing).
  ...envPlanIds(["WHOP_PLAN_FLEX_MONTH", "WHOP_PLAN_HALF_YEAR", "WHOP_PLAN_FLEX_TRIAL", "WHOP_PLAN_SITTING_PASS_90D"]),
]);

/** Plan ids from env names, trimmed; unset names add nothing. */
export function envPlanIds(names: readonly string[], env: Record<string, string | undefined> = process.env): string[] {
  return names.map((n) => env[n]?.trim()).filter((v): v is string => Boolean(v));
}

/** Whop's buyer-side membership page (documented in Whop's own help docs). */
export const WHOP_MANAGE_URL = "https://whop.com/@me/settings/memberships";
/** Same address without scheme, for plain-text copy. */
export const WHOP_MANAGE_TEXT = "whop.com/@me/settings/memberships";
export const BILLING_SUPPORT_EMAIL = "user-b7e46e80@example.com";

/** Public support promise ([name] 2026-10-11): replies in 1 to 2 working days. */
export const SUPPORT_REPLY_PROMISE = {
  de: "Wir antworten in der Regel innerhalb von 1 bis 2 Werktagen.",
  en: "We usually reply within 1 to 2 working days.",
} as const;

/** Question reports ([name] 2026-10-11, pick-support-time B): acknowledged within 3 working days. */
export const REPORT_ACK_PROMISE = {
  de: "Gemeldete Fragen sehen wir uns innerhalb von 3 Werktagen an.",
  en: "We look at reported questions within 3 working days.",
} as const;

/** Which plans renew, which do not. */
export function billingPlansSummary(lang: BillingLang): string {
  if (pricingV2Enabled()) return billingPlansSummaryV2(lang);
  const monthly = billingAmount(TIERS.first_month_19.price_cents, lang);
  const quarter = billingAmount(TIERS.first_3mo_27.price_cents, lang);
  const cohort = billingAmount(TIERS.premium_pass_guaranteed.price_cents, lang);
  return lang === "de"
    ? `Einzelmonat (${monthly} pro Monat) und 3-Monats-Tarif (${quarter} pro Quartal) sind Abos: Sie verlängern sich automatisch alle 30 bzw. 90 Tage und werden jeweils zum Verlängerungsdatum abgebucht, bis Sie kündigen. Die Prüfungs-Kohorte (${cohort} für 6 Monate) ist eine Einmalzahlung und verlängert sich nicht.`
    : `The Single Month (${monthly} per month) and 3-Month (${quarter} per quarter) plans are subscriptions: they renew automatically every 30 or 90 days and are charged on each renewal date until you cancel. The Exam Cohort (${cohort} for 6 months) is a one-time payment and does not renew.`;
}

/**
 * a-pricing-v2: the v2 offer in one statement (terms, FAQ, the Mentor's
 * app.billing.plans fact). Prices from TIERS. Formal Sie, no em dashes.
 */
export function billingPlansSummaryV2(lang: BillingLang): string {
  const flex = billingAmount(TIERS.flex_month.price_cents, lang);
  const pass = billingAmount(TIERS.sitting_pass.price_cents, lang);
  const half = billingAmount(TIERS.half_year.price_cents, lang);
  const ticket = billingAmount(TIERS.guarantee_ticket.price_cents, lang);
  const de = lang === "de";
  return de
    ? `Das Monatsabo (${flex} alle 30 Tage), der Prüfungspass (${pass} alle 90 Tage) und der 6-Monats-Tarif (${half} alle 180 Tage) sind Abos: Sie verlängern sich automatisch und werden jeweils zum Verlängerungsdatum abgebucht, bis Sie kündigen; kündigen können Sie jederzeit bei Whop. Der 6-Monats-Tarif verlängert sich nicht mehr, sobald Ihr Prüfungstermin vorbei ist, und für ihn erinnern wir Sie 7 Tage vor jeder Verlängerung per E-Mail. Das Garantie-Ticket (${ticket} für 12 Monate) ist eine Einmalzahlung und verlängert sich nicht automatisch. Ein früher als Einmalzahlung gekaufter Prüfungspass läuft unverändert weiter und verlängert sich nicht.`
    : `The monthly plan (${flex} every 30 days), the Sitting Pass (${pass} every 90 days) and the 6-month plan (${half} every 180 days) are subscriptions: they renew automatically and are charged on each renewal date until you cancel; you can cancel at Whop at any time. The 6-month plan stops renewing once your exam date has passed, and for it we remind you by email 7 days before every renewal. The Guarantee Ticket (${ticket} for 12 months) is a one-time payment and does not renew automatically. A Sitting Pass bought earlier as a one-time payment runs on unchanged and does not renew.`;
}

/**
 * a-card-trial-build-1024 (decision whop-card-trial-1024): the 3-day card
 * trial's sentences, one owner for the landing, the pricing tile and the FAQ.
 * Lektor APPROVE WITH CHANGES 24 Oct: "Pro-Test" / "Pro 3 Tage testen", card
 * required and 0 EUR today always stated, never a bare "gratis" (SoT 5.5),
 * "alle 30 Tage", never "pro Monat" (the plan renews every 30 days). Days from
 * src/lib/card-trial.ts, the amount from the v2 monthly plan in content-truth.
 */
export function cardTrialCopy(lang: BillingLang) {
  const days = CARD_TRIAL_DAYS.flex_month_trial;
  const amount = billingAmount(TIERS.flex_month.price_cents, lang);
  const zero = billingAmount(0, lang);
  return {
    de: {
      button: `Pro ${days} Tage testen`,
      terms: `Karte nötig, heute ${zero}. Nach den ${days} Tagen ${amount} alle 30 Tage, bis Sie kündigen. Kündigen Sie innerhalb der ${days} Tage, wird nichts abgebucht.`,
      sampleOrTrial: `Üben Sie mit der kostenlosen Probe: ${FREE_TIER.questions_per_exam_type} Fragen je Prüfung, ohne Karte. Oder testen Sie Pro ${days} Tage mit Karte.`,
      summary: `Der Pro-Test startet mit hinterlegter Karte: heute ${zero}, ${days} Tage voller Zugang. Kündigen Sie innerhalb der ${days} Tage, wird nichts abgebucht. Sonst werden am Ende des Pro-Tests ${amount} abgebucht, danach alle 30 Tage, bis Sie kündigen. Einmal pro Konto.`,
    },
    en: {
      button: `Try Pro for ${days} days`,
      terms: `Card required, ${zero} today. After the ${days} days, ${amount} every 30 days until you cancel. Cancel within the ${days} days and nothing is charged.`,
      sampleOrTrial: `Practise with the free sample: ${FREE_TIER.questions_per_exam_type} questions per exam, no card. Or try Pro for ${days} days with a card.`,
      summary: `The Pro trial starts with a card on file: ${zero} today, ${days} days of full access. Cancel within the ${days} days and nothing is charged. Otherwise ${amount} is charged at the end of the Pro trial, then every 30 days until you cancel. Once per account.`,
    },
  }[lang];
}

/** The Pro trial conversion, stated plainly. */
export function billingTrialSummary(lang: BillingLang): string {
  if (cardTrialCopyEnabled()) return cardTrialCopy(lang).summary;
  if (reverseTrialCopyEnabled()) {
    const de = lang === "de";
    return de
      ? `Neue Konten mit verknüpftem Telegram erhalten ${REVERSE_TRIAL_DAYS} Tage vollen Zugang, ohne Karte und ohne Abo, einmal pro Person und Telegram-Konto. Danach üben Sie mit der kostenlosen Probe weiter; Fragen, die Sie im Testzugang beantworten, werden darauf angerechnet. Es wird nichts abgebucht.`
      : `New accounts with a linked Telegram account get ${REVERSE_TRIAL_DAYS} days of full access, with no card and no subscription, once per person and Telegram account. Afterwards you keep practising with the free sample; questions answered during the trial count toward it. Nothing is charged.`;
  }
  // a-trial-stop-1228 ([name], 28 Dec 2026): no card trial on offer. The free sample is the way to try; a trial that
  // already runs keeps the terms its learner accepted.
  return lang === "de"
    ? `Es gibt derzeit keinen Pro-Test. Sie üben ${FREE_TIER.questions_per_exam_type} Fragen pro Fragenbank kostenlos und ohne Karte. Bereits gestartete Pro-Tests laufen unverändert zu den Bedingungen weiter, die beim Start galten.`
    : `There is currently no Pro trial. You practise ${FREE_TIER.questions_per_exam_type} questions per question bank for free, without a card. Pro trials that have already started continue unchanged on the terms that applied at the start.`;
}

/** How to cancel (plain text, safe for JSON-LD and emails). */
export function billingCancelSummary(lang: BillingLang): string {
  return lang === "de"
    ? `Verwalten Sie Ihre Mitgliedschaft bei Whop unter ${WHOP_MANAGE_TEXT} (Mitgliedschaft auswählen, dann „Cancel membership“; die Whop-Seite ist auf Englisch). Kündigen Sie vor dem nächsten Verlängerungsdatum, damit nicht erneut abgebucht wird. Wenn Sie Hilfe brauchen, schreiben Sie an ${BILLING_SUPPORT_EMAIL}.`
    : `You can manage your membership at Whop via ${WHOP_MANAGE_TEXT} (select your membership, then "Cancel membership"). Cancel before the next renewal date so you are not charged again. If you need help, email ${BILLING_SUPPORT_EMAIL}.`;
}

/**
 * a-v2-copy-surfaces-1021: the v2 renewal sentence, one owner for the
 * paywall (paywall-copy.ts), the FAQ and the AI-chat 402. Lektor-passed with
 * the paywall copy (a-lektor-copy-1b); MEDPRUF-COPY-AUDIT.md 21 Oct row.
 */
export const V2_RENEWAL_LINE: Record<BillingLang, string> = {
  de: "Monatsabo, Prüfungspass (alle 90 Tage) und 6-Monats-Tarif verlängern sich automatisch, bis Sie kündigen; kündigen können Sie jederzeit bei Whop. Der 6-Monats-Tarif endet nach Ihrem Prüfungstermin von selbst. Das Garantie-Ticket ist eine Einmalzahlung.",
  en: "The monthly plan, the Sitting Pass (every 90 days) and the 6-month plan renew automatically until you cancel; you can cancel at Whop at any time. The 6-month plan stops by itself after your exam date. The Guarantee Ticket is a one-time payment.",
};

/**
 * The same sentence while the 6-month plan is not on sale (halfYearReady
 * false): Lektor B1, 21 Oct (a renewal line must not present an unsold plan
 * as buyable).
 */
export const V2_RENEWAL_LINE_NO_HALF: Record<BillingLang, string> = {
  de: "Monatsabo und Prüfungspass (alle 90 Tage) verlängern sich automatisch, bis Sie kündigen; kündigen können Sie jederzeit bei Whop. Das Garantie-Ticket ist eine Einmalzahlung.",
  en: "The monthly plan and the Sitting Pass (every 90 days) renew automatically until you cancel; you can cancel at Whop at any time. The Guarantee Ticket is a one-time payment.",
};

/** The v2 renewal sentence for the plans on sale. halfYear defaults to the server env (false in a browser bundle). */
export function v2RenewalLine(lang: BillingLang, halfYear: boolean = halfYearReady()): string {
  return (halfYear ? V2_RENEWAL_LINE : V2_RENEWAL_LINE_NO_HALF)[lang];
}

/** Short neutral line for places that cannot tell which plan the user is on. */
export function billingNeutralLine(lang: BillingLang, opts: SurfaceTextOpts = {}): string {
  if (pricingV2Enabled()) return v2RenewalLine(lang, opts.halfYear ?? halfYearReady());
  return lang === "de"
    ? "Einzelmonat und 3-Monats-Tarif verlängern sich automatisch bis zur Kündigung. Die Prüfungs-Kohorte ist eine Einmalzahlung."
    : "The Single Month and 3-Month plans renew automatically until you cancel. The Exam Cohort is a one-time payment.";
}

/**
 * Under v2 only: the plans members bought before the flip, for the cancel
 * answer that existing members read. Null with the flag off (the neutral
 * line already names them).
 */
export function billingEarlierPlansLine(lang: BillingLang): string | null {
  return pricingV2Enabled() ? EARLIER_PLANS_LINE[lang] : null;
}

const EARLIER_PLANS_LINE: Record<BillingLang, string> = {
  de: "Früher gebuchte Monats- und 3-Monats-Tarife verlängern sich ebenfalls, bis Sie kündigen; die Prüfungs-Kohorte ist eine Einmalzahlung.",
  en: "Monthly and 3-month plans booked earlier also renew until you cancel; the Exam Cohort is a one-time payment.",
};

/** Default OFF until an end-to-end buyer cancellation receipt is recorded. */
export const VERIFIED_CANCEL_PATH = false;
export function billingAmount(cents: number, lang: BillingLang): string {
  return `${new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-US', {
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2,
  }).format(cents / 100)} €`;
}
export function billingTrialLine(lang: BillingLang, data: { priceAfterCents: number; trialDays: number; chargeAt?: string | null }): string {
  if (!Number.isInteger(data.priceAfterCents) || data.priceAfterCents < 0 || !Number.isInteger(data.trialDays) || data.trialDays <= 0) {
    return lang === 'de' ? 'Testbedingungen ansehen.' : 'View trial terms.';
  }
  const amount = billingAmount(data.priceAfterCents, lang);
  const chargeTime = data.chargeAt ? Date.parse(data.chargeAt) : NaN;
  const date = Number.isFinite(chargeTime) ? new Intl.DateTimeFormat(lang === 'de' ? 'de-DE' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Vienna' }).format(new Date(chargeTime)) : null;
  // The charge condition is a term of the plan (SoT section 2: every trial
  // line states the card, the auto-charge and cancelling before it), not a
  // promise about the self-serve path, so it is never hidden.
  // VERIFIED_CANCEL_PATH only gates "So kündigen Sie" links.
  // a-card-trial-build-1024 (Lektor 24 Oct): both card trial plans renew
  // every 30 days, so the line says "alle 30 Tage", not "monatlich".
  const zero = billingAmount(0, lang);
  return lang === 'de'
    ? `Pro ${data.trialDays} Tage testen: Karte nötig, heute ${zero}. ${date ? `Am ${date}` : 'Nach dem Pro-Test'} werden ${amount} abgebucht, danach alle 30 Tage, wenn Sie nicht vorher kündigen.`
    : `Try Pro for ${data.trialDays} days: card required, ${zero} today. ${date ? `On ${date},` : 'After the trial,'} ${amount} is charged, then every 30 days, unless you cancel before.`;
}
export type PaymentState = 'pending' | 'unmatched' | 'failed' | 'granted';
export function paymentStatusText(state: PaymentState, lang: BillingLang): string {
  const copy = {
    pending: { de: 'Zahlung wird geprüft, Zugang noch nicht aktiv.', en: 'Payment is being checked. Access is not active yet.' },
    unmatched: { de: 'Die Zahlung konnte Ihrem Konto noch nicht zugeordnet werden.', en: 'Payment could not yet be linked to your account.' },
    failed: { de: 'Zahlung oder Zugang konnte nicht geprüft werden.', en: 'Payment or access could not be checked.' },
    granted: { de: 'Ihr Pro-Zugang ist aktiv.', en: 'Your Pro access is active.' },
  };
  return copy[state][lang];
}

/** Existing reviewed money sentences, collected here so surfaces cannot own prices. */
const SURFACE_COPY = {
  "pharmakologie_pruefung_wien_page_tsx_0": "{cohort}",
  "pharmakologie_pruefung_wien_page_tsx_3": "Die Prüfungs-Kohorte bietet sechs Monate Zugang für {cohort}. Wenn Sie nach mindestens 70 % bearbeiteter Fragenbank nicht bestehen und Ihr offizielles Prüfungsergebnis hochladen, verlängern wir Ihren Zugang kostenlos bis zum nächsten offiziellen Termin mit offener Anmeldung plus 14 Tage, höchstens zweimal. Das ist eine Zugangsverlängerung, keine Geldrückerstattung. Die Rückerstattung innerhalb von 7 Tagen nach dem Kauf bleibt davon unberührt.",
  "pharmakologie_pruefung_wien_page_tsx_4": "The Exam Cohort provides six months of access for {cohort}. If you do not pass after working through at least 70 % of the question bank and upload your official exam result, we extend your access free until the next official sitting with open registration plus 14 days, at most twice. This is an access extension, not a cash refund. The refund within 7 days of purchase is not affected.",
  "pharmakologie_pruefung_wien_layout_tsx_0": "Free tier: 150 questions. Exam Cohort: {cohort} one-time for six months. See /pricing for current plans.",
  "surface_0": "Klinisches Wissen üben mit den Fragenbanken Kenntnisprüfung Wien, Stichprobentest und Pharmakologie. MedPrüf bietet über 10.000 kuratierte Übungsfragen. Die Wiener Bank enthält SIP4a/SIP5a-basierte Multiple-Choice-Übungen, keine Simulation der postgradualen ÖÄK-Arztprüfung Allgemeinmedizin. MedPrüf gibt es ab {monthly} pro Monat.",
  "surface_1": "Practise clinical knowledge with the Kenntnisprüfung Vienna, Stichprobentest and Pharmakologie question banks. MedPrüf offers over 10,000 curated practice questions. The Vienna bank contains SIP4a/SIP5a-based multiple-choice exercises, not a simulation of the postgraduate ÖÄK general medicine exam. Plans start at {monthly} per month.",
  "surface_2": "Monatsabo · {monthly} pro Monat",
  "surface_3": "Monthly · {monthly} per month",
  "surface_4": "Vollzugang · verlängert sich monatlich",
  "surface_5": "Full access · renews monthly",
  "surface_8": "{zero}",
  "surface_9": "{cohort}",
  "surface_10": "{zero}",
  "surface_11": "Karte hinterlegen, {zero} heute, dann {monthly} pro Monat, wenn Sie nicht vorher kündigen. Die Mitgliedschaft verwalten Sie bei Whop.",
  "surface_12": "Add a card, {zero} today, then {monthly} per month unless you cancel before. You manage the membership at Whop.",
  "surface_27": "Verfügbar sind das Monatsabo ({monthly} pro Monat), der 3-Monats-Tarif ({quarter} pro Quartal), die Prüfungs-Kohorte ({cohort} einmalig für 6 Monate) und der kostenlose Tarif. ",
  "surface_28": "Available are the monthly plan ({monthly} per month), the 3-month plan ({quarter} per quarter), the Exam Cohort ({cohort} once for 6 months), and the free tier. ",
  "surface_31": "Die kostenlose Version umfasst bis zu 150 Fragen pro Fragenbank. Das Monatsabo kostet {monthly} pro Monat und verlängert sich automatisch alle 30 Tage. Der 3-Monats-Tarif kostet {quarter} pro Quartal und verlängert sich automatisch alle 90 Tage. Beide Abos werden zum jeweiligen Verlängerungsdatum über Whop abgebucht, bis Sie kündigen. Die Prüfungs-Kohorte kostet einmalig {cohort} für sechs Monate und verlängert sich nicht automatisch.",
  "surface_32": "The free version includes up to 150 questions per question bank. The monthly plan costs {monthly} per month and renews automatically every 30 days. The 3-month plan costs {quarter} per quarter and renews automatically every 90 days. Both subscriptions are charged through Whop on each renewal date until you cancel. The Exam Cohort costs {cohort} once for six months and does not renew automatically."
} as const;
/**
 * a-pricing-v2: the sentences that name a plan, as the v2 offer states them
 * (PRICING_V2_ENABLED). {flex}, {pass}, {half}, {ticket}: v2 prices from
 * TIERS; {trialMonthly}: the card trial's renewal price, which stays on its
 * own Whop plan. Reviewed by the Content Steward (Lektor) before release.
 */
const SURFACE_COPY_V2: Partial<Record<keyof typeof SURFACE_COPY, string>> = {
  "pharmakologie_pruefung_wien_page_tsx_0": "{ticket}",
  "pharmakologie_pruefung_wien_page_tsx_3": "Das Garantie-Ticket bietet zwölf Monate Zugang für {ticket} als Einmalzahlung. Sie erhalten bis zu zwei weitere Jahre kostenlos, wenn Sie ein offizielles Ergebnis hochladen, mit dem Sie eine Prüfung nicht bestanden haben, oder eine Anmeldebestätigung für einen Termin nach dem Ende Ihres Tickets. Das ist eine Zugangsverlängerung, keine Geldrückerstattung. Die Rückerstattung innerhalb von 7 Tagen nach dem Kauf und Ihr gesetzliches Rücktrittsrecht bleiben davon unberührt.",
  "pharmakologie_pruefung_wien_page_tsx_4": "The Guarantee Ticket provides twelve months of access for {ticket} as a one-time payment. You receive up to two more years free when you upload an official result showing you did not pass an exam, or a registration confirmation for a sitting after your ticket ends. This is an access extension, not a cash refund. The refund within 7 days of purchase and your statutory right of withdrawal are not affected.",
  "pharmakologie_pruefung_wien_layout_tsx_0": "Free tier: 150 questions. Guarantee Ticket: {ticket} one-time for twelve months. See /pricing for current plans.",
  "surface_9": "{ticket}",
  "surface_11": "Karte hinterlegen, {zero} heute, dann {trialMonthly} pro Monat, wenn Sie nicht vorher kündigen. Die Mitgliedschaft verwalten Sie bei Whop.",
  "surface_12": "Add a card, {zero} today, then {trialMonthly} per month unless you cancel before. You manage the membership at Whop.",
  "surface_27": "Verfügbar sind das Monatsabo ({flex} alle 30 Tage), der Prüfungspass ({pass} alle 90 Tage), der 6-Monats-Tarif ({half} alle 180 Tage), das Garantie-Ticket ({ticket} einmalig für 12 Monate) und der kostenlose Tarif. ",
  "surface_28": "Available are the monthly plan ({flex} every 30 days), the Sitting Pass ({pass} every 90 days), the 6-month plan ({half} every 180 days), the Guarantee Ticket ({ticket} once for 12 months), and the free tier. ",
  "surface_31": "Die kostenlose Version umfasst bis zu 150 Fragen pro Fragenbank. Das Monatsabo kostet {flex} und verlängert sich automatisch alle 30 Tage. Der Prüfungspass kostet {pass} und verlängert sich automatisch alle 90 Tage. Der 6-Monats-Tarif kostet {half} und verlängert sich automatisch alle 180 Tage; sobald Ihr Prüfungstermin vorbei ist, verlängert er sich nicht mehr, und 7 Tage vor jeder Verlängerung des 6-Monats-Tarifs erinnern wir Sie per E-Mail. Alle drei Abos werden zum jeweiligen Verlängerungsdatum über Whop abgebucht, bis Sie kündigen; kündigen können Sie jederzeit bei Whop. Das Garantie-Ticket kostet einmalig {ticket} für zwölf Monate und verlängert sich nicht automatisch. Ein früher als Einmalzahlung gekaufter Prüfungspass läuft unverändert weiter und verlängert sich nicht.",
  "surface_32": "The free version includes up to 150 questions per question bank. The monthly plan costs {flex} and renews automatically every 30 days. The Sitting Pass costs {pass} and renews automatically every 90 days. The 6-month plan costs {half} and renews automatically every 180 days; once your exam date has passed we stop the renewal, and for the 6-month plan we remind you by email 7 days before every renewal. All three subscriptions are charged through Whop on each renewal date until you cancel; you can cancel at Whop at any time. The Guarantee Ticket costs {ticket} once for twelve months and does not renew automatically. A Sitting Pass bought earlier as a one-time payment runs on unchanged and does not renew.",
};

/**
 * a-v2-copy-surfaces-1021 (copy audit item 10): the plan sentences while the
 * 6-month plan is not on sale (halfYearReady false, checkout answers
 * PLAN_NOT_READY). The same SURFACE_COPY_V2 sentences without the 6-month
 * clause; the renewal-stop promise goes with it.
 */
const SURFACE_COPY_V2_NO_HALF: Partial<Record<keyof typeof SURFACE_COPY, string>> = {
  "surface_27": "Verfügbar sind das Monatsabo ({flex} alle 30 Tage), der Prüfungspass ({pass} alle 90 Tage), das Garantie-Ticket ({ticket} einmalig für 12 Monate) und der kostenlose Tarif. ",
  "surface_28": "Available are the monthly plan ({flex} every 30 days), the Sitting Pass ({pass} every 90 days), the Guarantee Ticket ({ticket} once for 12 months), and the free tier. ",
  "surface_31": "Die kostenlose Version umfasst bis zu 150 Fragen pro Fragenbank. Das Monatsabo kostet {flex} und verlängert sich automatisch alle 30 Tage. Der Prüfungspass kostet {pass} und verlängert sich automatisch alle 90 Tage. Beide Abos werden zum jeweiligen Verlängerungsdatum über Whop abgebucht, bis Sie kündigen; kündigen können Sie jederzeit bei Whop. Das Garantie-Ticket kostet einmalig {ticket} für zwölf Monate und verlängert sich nicht automatisch. Ein früher als Einmalzahlung gekaufter Prüfungspass läuft unverändert weiter und verlängert sich nicht.",
  "surface_32": "The free version includes up to 150 questions per question bank. The monthly plan costs {flex} and renews automatically every 30 days. The Sitting Pass costs {pass} and renews automatically every 90 days. Both subscriptions are charged through Whop on each renewal date until you cancel; you can cancel at Whop at any time. The Guarantee Ticket costs {ticket} once for twelve months and does not renew automatically. A Sitting Pass bought earlier as a one-time payment runs on unchanged and does not renew.",
};

export type SurfaceTextOpts = {
  /** Is the 6-month plan on sale? Default: halfYearReady() of the server env (false in a browser bundle). */
  halfYear?: boolean;
};

export function billingSurfaceText(key: keyof typeof SURFACE_COPY, lang: BillingLang, opts: SurfaceTextOpts = {}): string {
  if (pricingV2Enabled()) {
    const halfYear = opts.halfYear ?? halfYearReady();
    const v2 = (!halfYear ? SURFACE_COPY_V2_NO_HALF[key] : undefined) ?? SURFACE_COPY_V2[key];
    const values: Record<string, string> = {
      monthly: billingAmount(TIERS.flex_month.price_cents, lang),
      flex: billingAmount(TIERS.flex_month.price_cents, lang),
      pass: billingAmount(TIERS.sitting_pass.price_cents, lang),
      half: billingAmount(TIERS.half_year.price_cents, lang),
      ticket: billingAmount(TIERS.guarantee_ticket.price_cents, lang),
      trialMonthly: billingAmount(TIERS.first_month_19.price_cents, lang),
      zero: billingAmount(0, lang),
    };
    return (v2 ?? SURFACE_COPY[key]).replace(/\{(monthly|flex|pass|half|ticket|trialMonthly|zero)\}/g, (_, name: string) => values[name]);
  }
  const values: Record<string, string> = { monthly: billingAmount(TIERS.first_month_19.price_cents, lang), quarter: billingAmount(TIERS.first_3mo_27.price_cents, lang), cohort: billingAmount(TIERS.premium_pass_guaranteed.price_cents, lang), zero: billingAmount(0, lang), quarterMonthly: billingAmount(Math.round(TIERS.first_3mo_27.price_cents / TIERS.first_3mo_27.duration_months), lang) };
  return SURFACE_COPY[key].replace(/\{(monthly|quarter|cohort|zero|quarterMonthly)\}/g, (_, name: string) => values[name]);
}

export function billingAuthContext(lang: BillingLang, intent: 'free' | 'trial', terms?: { trialDays: number; priceAfterCents: number }): string {
  // An old trial link without a trial on offer reads as the free start it leads to.
  if (intent === 'trial' && terms) return billingTrialLine(lang, terms);
  return lang === 'de' ? `Kostenlos, ohne Karte: ${FREE_TIER.questions_per_exam_type} Fragen pro Fragenbank. Ihr Konto speichert Ihren Fortschritt.` : `Free, no card: ${FREE_TIER.questions_per_exam_type} questions per bank. Your account saves your progress.`;
}

export function billingFreeOffer(lang: BillingLang, amountCents: number = pricingV2Enabled() ? TIERS.flex_month.price_cents : TIERS.first_month_19.price_cents): string {
  const amount = billingAmount(amountCents, lang);
  return lang === 'de'
    ? `${FREE_TIER.questions_per_exam_type} Fragen pro Fragenbank mit Erklärungen, wo vorhanden, ohne Karte. Danach sind neue Fragen gesperrt. Pro ab ${amount} pro Monat.`
    : `${FREE_TIER.questions_per_exam_type} questions per bank with explanations where available, no card. New questions are locked after the limit. Pro from ${amount} per month.`;
}


/** Personal billing sentences use provider renewal fields independently of access expiry. */
export function billingAccountSentence(sub: import('./subscription-display').SubscriptionCardSnapshot, lang: BillingLang): string {
  const de = lang === 'de';
  const date = (value: string | null) => value && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat(de ? 'de-DE' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Vienna' }).format(new Date(value)) : null;
  const accessEnd = date(sub.expires_at);
  if (sub.status === 'refunded' && sub.revocation_reason === 'unknown') return de ? 'Zahlung rückgängig gemacht. Pro-Zugang aus dieser Zahlung ist beendet.' : 'Payment reversed. Pro access from this payment has ended.';
  if (sub.status === 'refunded') return de ? 'Zahlung erstattet. Pro-Zugang aus dieser Zahlung ist beendet.' : 'Payment refunded. Pro access from this payment has ended.';
  if (['chargeback', 'disputed'].includes(sub.status)) return de ? 'Zahlung zurückgebucht. Pro-Zugang aus dieser Zahlung ist beendet.' : 'Payment charged back. Pro access from this payment has ended.';
  if (sub.status === 'past_due' || sub.provider_status === 'past_due') return de ? 'Zahlung überfällig. Bitte prüfen Sie Ihre Abrechnung bei Whop.' : 'Payment overdue. Please check your billing at Whop.';
  if (sub.cancel_at_period_end || ['cancelled', 'canceled', 'canceling'].includes(sub.provider_status ?? sub.status)) {
    // a-pruefungspass-renew: each pass payment adds one spare day to our own
    // end date, but access stops at Whop's period end: state the earlier one,
    // unless other access outlasts this plan's row.
    const ownEnd = !sub.subscription_expires_at || !sub.expires_at || Math.abs(Date.parse(sub.subscription_expires_at) - Date.parse(sub.expires_at)) <= 60_000;
    const paidEnd = ownEnd && sub.paid_period_ends_at && sub.expires_at && Date.parse(sub.paid_period_ends_at) < Date.parse(sub.expires_at) ? date(sub.paid_period_ends_at) : null;
    const end = paidEnd ?? accessEnd;
    return sub.access_active && end
      ? de ? `Gekündigt. Pro bleibt bis ${end} aktiv.` : `Canceled. Pro remains active through ${end}.`
      : de ? 'Gekündigt. Pro-Zugang aus diesem Tarif ist beendet.' : 'Canceled. Pro access from this plan has ended.';
  }
  if (!sub.access_active || sub.status === 'expired') return de ? 'Pro-Zugang aus diesem Tarif ist abgelaufen.' : 'Pro access from this plan has expired.';
  if (sub.billing_cadence === 'one_time') return accessEnd
    ? de ? `Einmalzahlung. Ihr Zugang endet am ${accessEnd} und verlängert sich nicht.` : `One-time payment. Your access ends on ${accessEnd} and does not renew.`
    : de ? 'Einmalzahlung. Ihr Zugang verlängert sich nicht automatisch.' : 'One-time payment. Your access does not renew automatically.';
  const chargeDate = date(sub.next_charge_at);
  const amount = sub.next_charge_amount_cents;
  if (sub.provider_state_verified && sub.billing_cadence === 'auto_renews' && chargeDate && sub.next_charge_at && Date.parse(sub.next_charge_at) > Date.now() && amount != null && Number.isInteger(amount) && amount >= 0 && sub.billing_interval_days) {
    const money = billingAmount(amount, lang);
    const cadence = sub.billing_interval_days === 30 ? (de ? 'pro Monat' : 'per month') : (de ? `alle ${sub.billing_interval_days} Tage` : `every ${sub.billing_interval_days} days`);
    return sub.is_trial
      ? de ? `Pro-Test bis ${chargeDate}, danach ${money} ${cadence}.` : `Pro trial through ${chargeDate}, then ${money} ${cadence}.`
      : de ? `Verlängert sich am ${chargeDate} mit ${money}, danach ${cadence}.` : `Renews on ${chargeDate} at ${money}, then ${cadence}.`;
  }
  return de ? 'Wir zeigen Ihnen die Details, sobald sie vorliegen. Ihre Abrechnung sehen Sie bei Whop.' : 'We will show details once they are available. You can see your billing at Whop.';
}

export function billingPrechargeReminder(date: string, cents: number, lang: BillingLang): { subject: string; sentence: string; steps: string } {
  const amount = billingAmount(cents, lang);
  return lang === 'de' ? {
    subject: `Ihr Pro-Test endet am ${date}`,
    sentence: `Am ${date} werden ${amount} abgebucht, danach alle 30 Tage. Wenn Sie nicht weitermachen möchten, kündigen Sie vorher.`,
    steps: 'Melden Sie sich bei Whop mit derselben E-Mail an, wählen Sie Ihre Mitgliedschaft und dann „Cancel membership“. Die Whop-Seite ist auf Englisch.',
  } : {
    subject: `Your Pro trial ends on ${date}`,
    sentence: `On ${date}, ${amount} is charged, then every 30 days. If you do not want to continue, cancel beforehand.`,
    steps: 'Log in to Whop with the same email, select your membership, then "Cancel membership".',
  };
}

/**
 * KI-Mentor billing sentences (a39, MUX-109, OW-26): the one owner read by
 * /terms, /privacy-adjacent copy and the FAQ. Numbers come from
 * mentor-public/ladder.ts (seed-checked), refunds from REFUND, cancellation
 * from billingCancelSummary. Rendered only behind mentorPublicCopyEnabled().
 * Formal Sie, no em dashes.
 */
export const MENTOR_BILLING = {
  renewal: {
    de: `Mentor-Pakete sind Abos: Sie verlängern sich alle ${MENTOR_LADDER.basis.periodDays} Tage und schreiben dabei jeweils neue Mentor-Credits gut, bis Sie kündigen.`,
    en: `Mentor packages are subscriptions: they renew every ${MENTOR_LADDER.basis.periodDays} days and add new mentor credits each time, until you cancel.`,
  },
  grace: {
    de: `Nicht genutzte Credits eines Paket-Zeitraums bleiben noch ${MENTOR_GRACE_DAYS} Tage nach dessen Ende nutzbar und verfallen danach.`,
    en: `Unused credits from a package period stay usable for ${MENTOR_GRACE_DAYS} more days after it ends and then expire.`,
  },
  rollover: {
    de: "Credits werden nicht in einen späteren Zeitraum übertragen.",
    en: "Credits do not roll over into a later period.",
  },
  /** Lektor F12 (18 Oct): the v2 line-up, read by /terms while pricingV2Enabled(). */
  included: {
    de: `Jeder Pro-Tarif (Monatsabo, Prüfungspass, 6 Monate) enthält ${MENTOR_LADDER.pro.credits} Credits für den KI-Mentor je ${MENTOR_LADDER.pro.periodDays} Tage, das Garantie-Ticket und die Prüfungs-Kohorte je ${MENTOR_LADDER.cohort.credits}. Inklusive Credits gelten nur im jeweiligen ${MENTOR_LADDER.pro.periodDays}-Tage-Zeitraum, höchstens bis zum Ende Ihres Tarifs, und werden nicht übertragen.`,
    en: `Every Pro plan (Monthly plan, Sitting Pass, 6 months) includes ${MENTOR_LADDER.pro.credits} AI Mentor credits per ${MENTOR_LADDER.pro.periodDays} days, the Guarantee Ticket and the Exam Cohort ${MENTOR_LADDER.cohort.credits} each. Included credits are valid only within their ${MENTOR_LADDER.pro.periodDays}-day period, at most until your plan ends, and do not roll over.`,
  },
  /** The same rule before the v2 offer (no v2 plan names). */
  includedV1: {
    de: `Jeder Pro-Tarif enthält ${MENTOR_LADDER.pro.credits} Credits für den KI-Mentor je ${MENTOR_LADDER.pro.periodDays} Tage, die Prüfungs-Kohorte ${MENTOR_LADDER.cohort.credits}. Inklusive Credits gelten nur im jeweiligen ${MENTOR_LADDER.pro.periodDays}-Tage-Zeitraum, höchstens bis zum Ende Ihres Tarifs, und werden nicht übertragen.`,
    en: `Every Pro plan includes ${MENTOR_LADDER.pro.credits} AI Mentor credits per ${MENTOR_LADDER.pro.periodDays} days, the Exam Cohort ${MENTOR_LADDER.cohort.credits}. Included credits are valid only within their ${MENTOR_LADDER.pro.periodDays}-day period, at most until your plan ends, and do not roll over.`,
  },
  /** Lektor F5/F19: the rule for included lots (no grace), read by the public FAQ and answer page. */
  includedRule: {
    de: `Inklusive Credits gelten nur im jeweiligen ${MENTOR_LADDER.pro.periodDays}-Tage-Zeitraum und werden nicht übertragen.`,
    en: `Included credits are valid only within their ${MENTOR_LADDER.pro.periodDays}-day period and do not roll over.`,
  },
  topup: {
    de: "Einmalige Aufladungen gelten für die beim Kauf angegebene Dauer und verlängern sich nicht.",
    en: "One-time top-ups are valid for the period stated at purchase and do not renew.",
  },
  refund: {
    de: `${REFUND.copy.de} Wird eine Zahlung erstattet oder zurückgebucht, entfernen wir die Mentor-Credits, die mit dieser Zahlung gutgeschrieben wurden. Bereits verbrauchte Credits aus einer erstatteten oder zurückgebuchten Mentor-Paket-Zahlung ziehen wir von Ihrem übrigen Guthaben und von späteren Gutschriften ab.`,
    en: `${REFUND.copy.en} If a payment is refunded or charged back, we remove the mentor credits that payment added. Credits from a refunded or charged-back mentor package payment that you already used are deducted from your remaining balance and from later credits.`,
  },
  cancel: {
    de: billingCancelSummary("de"),
    en: billingCancelSummary("en"),
  },
  support: {
    de: `Bei Problemen mit einer Zahlung schreiben Sie an ${BILLING_SUPPORT_EMAIL}. ${SUPPORT_REPLY_PROMISE.de}`,
    en: `For payment problems, email ${BILLING_SUPPORT_EMAIL}. ${SUPPORT_REPLY_PROMISE.en}`,
  },
} as const;
