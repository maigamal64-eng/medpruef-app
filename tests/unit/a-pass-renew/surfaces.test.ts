import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sittingFit } from "@/lib/pricing-v2/fit";
import { fitLines } from "@/app/pricing/_parts/fit-copy";
import { CADENCE_DAYS, confirmLines, nearSittingLine, planFacts } from "@/app/pricing/_parts/plans";
import { billingPlansSummaryV2, billingSurfaceText, V2_RENEWAL_LINE, V2_RENEWAL_LINE_NO_HALF, type BillingLang } from "@/lib/billing-copy";
import { renderAccessEndingReminder } from "@/lib/email/access-ending-template";
import { renderLlmsFullTxt, renderLlmsTxt, v2PaidSentence } from "@/lib/agent-docs/render-llms";
import { planFitSection, planFitSkillSection } from "@/lib/agent-docs/germany";
import { v2JsonLdOffers } from "@/lib/pricing-v2/structured";
import { v2LandingPreview } from "@/lib/pricing-v2/landing-preview";
import { v2Readiness } from "@/lib/pricing-v2/readiness";
import { TIERS as NP } from "@/lib/nowpayments";
import { CHANGELOG } from "@/lib/changelog";
import { t } from "@/lib/i18n";

// By title: later entries stand above it.
const RENEW_ENTRY = CHANGELOG.find((e) => e.title.de === "Prüfungspass verlängert sich jetzt alle 90 Tage")!;

// a-pp-renew-build-1222, SPEC test 3: the charges the card counts, and every
// surface that sells the pass. Strings are the Lektor finals of 22 Dec 2026
// (reports/backlog-out/a-lektor-pass-renew-1222/LEKTOR.md).
const DAY = 86_400_000;
const NOW = new Date("2026-12-28T10:00:00Z");
const PASS = { WHOP_PLAN_SITTING_PASS_90D: "plan_TESTpass90" };
const at = (days: number) => { const d = new Date(NOW.getTime() + days * DAY).toISOString().slice(0, 10); return { date: d, lastDay: d }; };
const pass = (days: number) => sittingFit(at(days), NOW, { guard: false }).plans.sitting_pass;

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_PRICING_V2", "true"));
afterEach(() => vi.unstubAllEnvs());

describe("the charges to the sitting", () => {
  it("40 days out: one charge; 100 days out: two, with the renewal date", () => {
    expect(pass(40)).toMatchObject({ covers: true, charges: 1, totalCents: 5900, firstRenewalAt: null, accessUntil: null });
    expect(pass(100)).toMatchObject({ covers: true, charges: 2, totalCents: 11800, firstRenewalAt: new Date(NOW.getTime() + 90 * DAY).toISOString() });
    expect(pass(200)).toMatchObject({ covers: true, charges: 3, totalCents: 17700 });
  });
  it("a sitting on the day Whop charges counts that charge", () => {
    expect([pass(89).charges, pass(90).charges]).toEqual([1, 2]);
  });
  it("the card says it in both languages", () => {
    expect(fitLines(pass(40), "de")).toEqual(["90 Tage reichen bis zu Ihrem Termin: einmal 59 €. Danach verlängert sich der Pass alle 90 Tage, bis Sie kündigen; das geht jederzeit bei Whop."]);
    expect(fitLines(pass(40), "en")).toEqual(["90 days reach your sitting: 59 € once. After that the pass renews every 90 days until you cancel, which you can do at Whop at any time."]);
    expect(fitLines(pass(200), "de")).toEqual(["90 Tage reichen nicht bis zu Ihrem Termin. Der Pass verlängert sich am 28. März 2027 und danach alle 90 Tage, jeweils mit 59 €. Bis zu Ihrem Termin: 3 Abbuchungen, zusammen 177 €. Er verlängert sich weiter, bis Sie kündigen; das geht jederzeit bei Whop."]);
    expect(fitLines(pass(100), "en")).toEqual(["90 days do not reach your sitting. The pass renews on 28 March 2027 and then every 90 days, at 59 € each time. Up to your sitting: 2 charges, 118 € in total. It keeps renewing until you cancel, which you can do at Whop at any time."]);
  });
});

describe("card, confirm sheet, near sitting, sitting ask", () => {
  it("the card", () => {
    const de = planFacts("sitting_pass", "de"), en = planFacts("sitting_pass", "en");
    expect([de.price, de.period, en.price, en.period]).toEqual(["59 € alle 90 Tage", "alle 90 Tage", "59 € every 90 days", "every 90 days"]);
    expect(de.renewal).toBe("Verlängert sich automatisch alle 90 Tage mit 59 €, bis Sie kündigen. Kündigen können Sie jederzeit bei Whop; Ihr Zugang läuft dann bis zum Ende des bezahlten Zeitraums.");
    expect(en.renewal).toBe("Renews automatically every 90 days at 59 € until you cancel. You can cancel at Whop at any time; your access then runs to the end of the period you paid for.");
    expect([de.cancel, en.cancel]).toEqual(["Abgebucht wird zu jedem Verlängerungsdatum, bis Sie bei Whop kündigen.", "Charged on each renewal date until you cancel at Whop."]);
    expect([de.cta, de.ctaExtend]).toEqual(Array(2).fill("Prüfungspass für 59 € alle 90 Tage starten"));
    expect([en.cta, en.ctaExtend]).toEqual(Array(2).fill("Start the Sitting Pass for 59 € every 90 days"));
    expect(CADENCE_DAYS.sitting_pass).toBe(90);
  });
  it("the confirm sheet: price, today, next charge, how to cancel", () => {
    expect(confirmLines("sitting_pass", "de", NOW)).toEqual([
      "Prüfungspass: 59 € alle 90 Tage",
      "Heute: 59 €",
      "Nächste Abbuchung am 28. März 2027 mit 59 €, danach alle 90 Tage, bis Sie kündigen.",
      "Kündigen können Sie jederzeit unter whop.com/@me/settings/memberships. Danach wird nichts mehr abgebucht, und Ihr Zugang läuft bis zum Ende des bezahlten Zeitraums.",
      "Abgebucht wird zu jedem Verlängerungsdatum, bis Sie bei Whop kündigen.",
    ]);
    expect(confirmLines("sitting_pass", "en", NOW)[3]).toBe("You can cancel at any time at whop.com/@me/settings/memberships. Nothing more is charged after that, and your access runs to the end of the period you paid for.");
  });
  it("near sitting and sitting ask", () => {
    expect(nearSittingLine("de")).toBe("Für einen nahen Termin: 90 Tage für 59 €. Danach verlängert sich der Pass alle 90 Tage, bis Sie kündigen; das geht jederzeit bei Whop.");
    expect(nearSittingLine("en")).toBe("For a near sitting: 90 days for 59 €. After that the pass renews every 90 days until you cancel, which you can do at Whop at any time.");
    expect(t("account_sitting_required", "de")).toContain("ob 90 Tage Prüfungspass bis zu Ihrem Termin reichen");
    expect(t("account_sitting_required", "en")).toContain("whether 90 days of the Sitting Pass reach your sitting");
  });
});

/** Every sentence a learner, a mail reader or an AI file gets about the pass. */
function surfaces(lang: BillingLang): Record<string, string> {
  const mail = (returningPrices: boolean) => renderAccessEndingReminder({ firstName: null, lang, accessEndsAtIso: "2027-01-20T10:00:00Z", qsAnswered: 10, accuracyPct: 70, streakDays: 2, now: NOW, activeExam: "kenntnispruefung", returningPrices }).htmlBody;
  const tile = v2LandingPreview(v2Readiness(PASS)).tiers[0];
  return {
    card: Object.values(planFacts("sitting_pass", lang)).filter(Boolean).join(" "),
    confirm: confirmLines("sitting_pass", lang, NOW).join(" "),
    near: nearSittingLine(lang),
    fit1: fitLines(pass(40), lang).join(" "),
    fit2: fitLines(pass(100), lang).join(" "),
    summary: billingPlansSummaryV2(lang),
    line: V2_RENEWAL_LINE[lang],
    lineNoHalf: V2_RENEWAL_LINE_NO_HALF[lang],
    ...Object.fromEntries([true, false].flatMap((halfYear) => (lang === "de" ? ["surface_27", "surface_31"] as const : ["surface_28", "surface_32"] as const).map((k) => [`${k}:${halfYear}`, billingSurfaceText(k, lang, { halfYear })]))),
    mail: mail(false), mailReturning: mail(true),
    landing: `${tile.name[lang]} ${tile.period[lang]} ${tile.pitch[lang]}`,
    admin: lang === "de" ? NP.sitting_pass.humanNameDe : NP.sitting_pass.humanName,
    changelog: `${RENEW_ENTRY.title[lang]}. ${RENEW_ENTRY.description[lang]}`,
    ...(lang === "en" ? {
      llms: v2PaidSentence(PASS), fitDoc: planFitSection(PASS), fitSkill: planFitSkillSection(PASS),
      jsonld: v2JsonLdOffers(PASS).map((o) => `${o.name}: ${o.description}`).join("\n"),
    } : {}),
  };
}
/** Sentences about the pass; the ones about a pass already bought as one payment are true as they stand. */
const passSentences = (text: string) => text.replace(/<li>/g, "\n").replace(/<[^>]+>/g, "").split(/\n|(?<=[.!?])\s+/)
  .filter((s) => /Prüfungspass|Sitting Pass/.test(s) && !/als Einmalzahlung gekaufter|bought earlier as a one-time/.test(s));

describe("no surface sells the pass as one payment", () => {
  it.each(["de", "en"] as const)("%s", (lang) => {
    for (const [name, text] of Object.entries(surfaces(lang))) {
      expect(text, name).toMatch(lang === "de" ? /90 Tage/ : /90 days/);
      expect(text, name).not.toMatch(/[–—]|unbegrenzt|unlimited/i);
      for (const s of passSentences(text)) {
        // The Ticket shares the plan list sentence and stays one payment.
        const own = s.replace(/(das Garantie-Ticket|the Guarantee Ticket) \([^)]*\)/gi, "").replace("fits once the sitting", "fits when the sitting");
        expect(own, name).not.toMatch(/einmalig|Einmalzahlung|kein Abo|nichts zu kündigen|nothing to cancel|\bonce\b|one-time|no subscription|höchstens 3 Monate|at most 3 months/i);
      }
    }
    for (const name of ["card", "confirm", "near", "fit1", "fit2"]) expect(surfaces(lang)[name], name).not.toMatch(/Einmalzahlung|nichts zu kündigen|nothing to cancel|one-time/i);
  });
  it("where the pass is sold, how to cancel is said", () => {
    for (const lang of ["de", "en"] as const) {
      const s = surfaces(lang);
      for (const name of Object.keys(s).filter((k) => !/^(surface_2[78]|admin)/.test(k))) expect(s[name], name).toMatch(/kündigen|kündbar|cancel/i);
    }
  });
  it("the terms and the plans answer promise the reminder for the 6-month plan only", () => {
    expect(billingPlansSummaryV2("de")).toContain("für ihn erinnern wir Sie 7 Tage vor jeder Verlängerung per E-Mail");
    expect(billingSurfaceText("surface_32", "en", { halfYear: true })).toContain("for the 6-month plan we remind you by email 7 days before");
    expect(billingSurfaceText("surface_31", "de", { halfYear: false })).not.toMatch(/erinnern/);
  });
  it("standing texts tell the earlier one-payment buyer that nothing changes", () => {
    expect(billingPlansSummaryV2("de")).toMatch(/Ein früher als Einmalzahlung gekaufter Prüfungspass läuft unverändert weiter und verlängert sich nicht\.$/);
    expect(billingPlansSummaryV2("en")).toMatch(/A Sitting Pass bought earlier as a one-time payment runs on unchanged and does not renew\.$/);
  });
  it("page source: the FAQ answer and the removed end-date line", () => {
    const src = readFileSync(join(process.cwd(), "src/app/pricing/PricingClient.tsx"), "utf8");
    expect(src).not.toMatch(/Prüfungspass und Garantie-Ticket sind Einmalzahlungen|also vor Ihrem Termin|Der Zugang endet von selbst|passEnd/);
    expect(src).toContain("Das gilt auch für den Prüfungspass, der sich alle 90 Tage verlängert.");
    expect(src).toContain("This also applies to the Sitting Pass, which renews every 90 days.");
  });
});

describe("agent files and JSON-LD follow readiness", () => {
  it("sell the pass with its renewal while it is ready, never otherwise", () => {
    expect(v2PaidSentence(PASS)).toContain("a Sitting Pass at €59 (renews every 90 days until cancelled at Whop)");
    expect(planFitSection(PASS)).toContain("the Sitting Pass at €59 every 90 days, renewing until cancelled at Whop.");
    expect(v2JsonLdOffers(PASS).find((o) => o.name === "Sitting Pass")!.description).toBe("Full access at 59 €, renews every 90 days until cancelled at Whop. Payable by card (Visa, Mastercard, Apple Pay).");
    for (const text of [renderLlmsTxt({}, true), renderLlmsFullTxt(true, {}), JSON.stringify(v2JsonLdOffers({}))]) expect(text).not.toContain("Sitting Pass");
  });
});
