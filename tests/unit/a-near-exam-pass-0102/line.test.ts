/** Spec section 5, points 1 to 4: the wall line and the cancel line, computed with the real calendar, prices and fit rules. */
import { describe, expect, it } from "vitest";
import { HELD_SITTINGS } from "../helpers/unconfirmed-window";
import { OFFICIAL_SITTINGS } from "@/lib/exam-dates";
import { A1_ASK_LINE } from "@/lib/free-empty-sitting/copy";
import { formatOfficialDate } from "@/lib/i18n-dates";
import { flexFit, passFit, sittingFit } from "@/lib/pricing-v2/fit";
import { planName, planPrice } from "@/lib/pricing-v2/price-facts";
import { billingAmount } from "@/lib/billing-copy";
import { nearExamCancelLine, nearExamLine, runningAccessEnd, type NearExamInput } from "@/lib/near-exam/rules";
import { nearExamLineEnabled } from "@/lib/near-exam/flag";
import { NEAR_EXAM_COPY } from "@/lib/near-exam/copy";
import { parseNearExamLine } from "@/lib/near-exam/contract";

const at = (iso: string) => new Date(iso.length > 10 ? iso : `${iso}T10:00:00Z`);
const ready = { flex_month: true, sitting_pass: true, half_year: false, guarantee_ticket: true };
/** Stichprobentest Innsbruck on 3 Feb 2027, seen `days` days before. */
const STP = "2027-02-03";
const before = (day: string, days: number) => new Date(Date.parse(`${day}T10:00:00Z`) - days * 86_400_000);
const input = (over: Partial<NearExamInput> = {}): NearExamInput => ({
  now: before(STP, 38), lang: "de", gate: "qbank_limit", bank: "kmp_innsbruck", examDate: STP, v2: true, guard: false, ready, onlyCurrentPlans: true, ...over,
});
const sitting = (over: Partial<NearExamInput> = {}) => {
  const r = nearExamLine(input(over));
  if (r.state !== "sitting") throw new Error(`expected a sitting line, got ${r.state}`);
  return r;
};
/** Every day up to 125, then every sixth: each boundary of the three plans, without 400 calendar reads per case. */
const DISTANCES = Array.from({ length: 400 }, (_, i) => i + 1).filter((d) => d <= 125 || d % 6 === 0);
const PRESSURE = /spar|günstig|billig|rabatt|garantie|nur noch|jetzt|save|cheap|discount|guarantee|only|hurry|now\b|lowest/i;

describe("switch", () => {
  it("is off unless the literal true", () => {
    for (const v of [undefined, "", "1", "TRUE", "false"]) expect(nearExamLineEnabled({ NEAR_EXAM_LINE_ENABLED: v })).toBe(false);
    expect(nearExamLineEnabled({ NEAR_EXAM_LINE_ENABLED: "true" })).toBe(true);
  });
});

describe("5.1 a sitting 38 days away at the question limit", () => {
  it.each(["de", "en"] as const)("%s: sitting and days, the pass with price, 90 days and renewal, monthly with 2 charges and their total", (lang) => {
    const r = sitting({ lang });
    expect(r.kind).toBe("near_pass");
    expect(r.days).toBe("31-60");
    expect(r.lines).toHaveLength(3);
    const row = OFFICIAL_SITTINGS.find((s) => s.date === STP)!;
    expect(r.lines[0]).toContain(row.learner_label[lang]);
    expect(r.lines[0]).toContain(formatOfficialDate(STP, lang));
    expect(r.lines[0]).toContain("38");
    expect(r.lines[1]).toContain(planName("sitting_pass", lang));
    expect(r.lines[1]).toContain(planPrice("sitting_pass", lang));
    expect(r.lines[1].match(/\b90\b/g)).toHaveLength(2);
    expect(r.lines[1]).toMatch(lang === "de" ? /verlängert sich alle 90 Tage, bis Sie kündigen/ : /renews every 90 days until you cancel/);
    const flex = flexFit({ date: STP, lastDay: STP }, before(STP, 38));
    expect(flex.charges).toBe(2);
    expect(r.lines[2]).toContain(planName("flex_month", lang));
    expect(r.lines[2]).toContain(lang === "de" ? "2 Zahlungen" : "2 payments");
    expect(r.lines[2]).toContain(billingAmount(flex.totalCents, lang));
    expect(r.cta.href).toBe("/pricing?gate=qbank_limit&bank=kmp_innsbruck&sitting=2027-02-03&sitting_end=2027-02-03");
  });
  it("the mock exam wall carries its own gate in the link", () => {
    expect(sitting({ gate: "mock_exam" }).cta.href).toBe("/pricing?gate=mock_exam&bank=kmp_innsbruck&sitting=2027-02-03&sitting_end=2027-02-03");
  });
  it("any language but German reads English", () => {
    expect(sitting({ lang: "tr" })).toEqual(sitting({ lang: "en" }));
  });
});

describe("5.2 charges follow the distance, no saving is claimed", () => {
  it.each([[20, 1, "1-30"], [38, 2, "31-60"], [75, 3, "61-90"]] as const)("%i days away: %i monthly charges", (days, charges, bucket) => {
    for (const lang of ["de", "en"] as const) {
      const r = sitting({ now: before(STP, days), lang });
      expect(r.kind).toBe("near_pass");
      expect(r.days).toBe(bucket);
      const word = lang === "de" ? (charges === 1 ? "1 Zahlung," : `${charges} Zahlungen,`) : (charges === 1 ? "1 payment," : `${charges} payments,`);
      expect(r.lines[2]).toContain(word);
      expect(r.lines[2]).toContain(billingAmount(charges * 2400, lang));
      expect([...r.lines, r.cta.label].join(" ")).not.toMatch(PRESSURE);
    }
  });
  it("one day away says one day", () => {
    expect(sitting({ now: before(STP, 1) }).lines[0]).toContain("noch 1 Tag");
    expect(sitting({ now: before(STP, 1), lang: "en" }).lines[0]).toContain("1 day left");
  });
  it("from 1 to 400 days: the pass line only while one payment reaches the sitting, the totals of sittingFit", () => {
    for (const days of DISTANCES) {
      const now = before(STP, days);
      const s = { date: STP, lastDay: STP };
      const r = sitting({ now });
      const onePass = passFit(s, now).charges === 1;
      expect(r.kind === "near_pass", String(days)).toBe(days <= 90 && onePass);
      if (r.kind === "fit") {
        const fit = sittingFit(s, now, { guard: false, ready });
        const text = r.lines.join(" ");
        expect(text, String(days)).toContain(planName(fit.recommended, "de"));
        expect(text, String(days)).toContain(billingAmount(fit.plans[fit.recommended].totalCents, "de"));
      }
    }
  });
  it("on the 90th day the first renewal falls before the exam is over, so the pass line gives way", () => {
    expect(passFit({ date: STP, lastDay: STP }, before(STP, 90)).charges).toBe(2);
    expect(sitting({ now: before(STP, 90) })).toMatchObject({ kind: "fit", days: "61-90" });
    expect(sitting({ now: before(STP, 89) })).toMatchObject({ kind: "near_pass", days: "61-90" });
  });
});

describe("more than 90 days away: the existing sentence with the recommended plan and its total", () => {
  it("names the plan, the total and its renewal", () => {
    const r = sitting({ now: before(STP, 95) });
    expect(r).toMatchObject({ kind: "fit", days: "90+" });
    expect(r.lines[0]).toBe("Ihr Termin: Stichprobentest Innsbruck, 3. Februar 2027. Am günstigsten deckt Ihren Termin dieser Tarif ab: Monatsabo. Bis zu Ihrem Termin insgesamt 96 €.");
    expect(r.lines[1]).toMatch(/30 Tage, bis Sie kündigen/);
  });
  it("claims the lowest total only when it is the lowest among the plans on sale", () => {
    const all = { ...ready, half_year: true };
    for (const days of DISTANCES.filter((d) => d > 90)) for (const lang of ["de", "en"] as const) {
      const now = before(STP, days);
      const fit = sittingFit({ date: STP, lastDay: STP }, now, { guard: true, ready: all });
      const lowest = Math.min(...Object.values(fit.plans).map((p) => p.totalCents));
      const says = /günstigsten|lowest cost/.test(sitting({ now, lang, ready: all, guard: true }).lines.join(" "));
      expect(says, `${days} ${lang}`).toBe(fit.plans[fit.recommended].totalCents === lowest);
    }
  });
  it("an earlier payer may book cheaper old plans, so nothing is called the lowest cost", () => {
    for (const lang of ["de", "en"] as const) {
      const text = sitting({ now: before(STP, 95), lang, onlyCurrentPlans: false }).lines.join(" ");
      expect(text).not.toMatch(/günstigsten|lowest cost/);
      expect(text).toContain("96 €");
    }
  });
  it("the 6-month plan is said to stop renewing after the exam, the others are not", () => {
    const over = { now: before(STP, 121), guard: true, ready: { ...ready, half_year: true } };
    expect(sitting(over).lines[1]).toContain("180 Tage, bis Sie kündigen. Ist Ihr Prüfungstermin vorbei");
    expect(sitting({ now: before(STP, 121) }).lines[1]).not.toContain("vorbei");
  });
  it("a one-time plan is not said to renew", () => {
    const r = sitting({ now: before(STP, 300) });
    expect(r.lines.join(" ")).toContain(planName("guarantee_ticket", "de"));
    expect(r.lines[1]).toMatch(/Einmalzahlung/);
    expect(r.lines[1]).not.toMatch(/verlängert sich alle/);
  });
});

describe("the pass is not on sale", () => {
  it("no pass line; the sitting and the monthly total stay", () => {
    const r = sitting({ ready: { ...ready, sitting_pass: false } });
    expect(r.kind).toBe("fit");
    expect(r.lines.join(" ")).not.toContain("Prüfungspass");
    expect(r.lines).toHaveLength(2);
    expect(r.lines[1]).toContain("2 Zahlungen");
  });
  it("the old offer (pricing v2 off): today's wall", () => {
    expect(nearExamLine(input({ v2: false }))).toEqual({ state: "none" });
    expect(nearExamLine(input({ v2: false, examDate: null }))).toEqual({ state: "none" });
  });
});

describe("5.3 no date, and every case that keeps today's wall", () => {
  it("no saved date: the existing ask line word for word with its button", () => {
    for (const lang of ["de", "en"] as const) {
      expect(nearExamLine(input({ examDate: null, lang }))).toEqual({ state: "ask", kind: "ask", days: "none", lines: [A1_ASK_LINE[lang].body], cta: { label: A1_ASK_LINE[lang].cta, href: "/settings#exam-date" } });
    }
  });
  it.each([
    ["past", { examDate: "2026-11-23", bank: "pharma" }],
    ["today", { now: at(STP) }],
    ["an exam week that has started", { bank: "pharma", examDate: "2027-01-18", now: at("2027-01-19") }],
    ["unconfirmed window", { bank: "kenntnispruefung", examDate: "2027-03-10", sittings: HELD_SITTINGS }],
    ["not an official date", { examDate: "2027-02-04" }],
    ["a date of another bank", { bank: "kenntnispruefung" }],
    ["an unknown bank", { bank: "fsp" }],
    ["no bank", { bank: null }],
    ["a broken date", { examDate: "soon" }],
    ["a bank without official rows", { sittings: [] }],
    ["no date and a bank without official rows", { examDate: null, sittings: [] }],
  ] as Array<[string, Partial<NearExamInput>]>)("%s: none", (_name, over) => {
    expect(nearExamLine(input(over))).toEqual({ state: "none" });
  });
  it("the day changes at midnight in Vienna, not in UTC", () => {
    expect(nearExamLine(input({ now: at("2027-02-02T22:59:00Z") })).state).toBe("sitting");
    expect(nearExamLine(input({ now: at("2027-02-02T23:01:00Z") })).state).toBe("none");
  });
  it("an exam week counts to its last day and carries it in the link", () => {
    const r = sitting({ bank: "pharma", examDate: "2027-01-18", now: at("2026-12-31") });
    expect(r.cta.href).toContain("sitting=2027-01-18&sitting_end=2027-01-22");
    // Two exams share the week: neither is presented as the learner's one exam.
    expect(r.lines[0]).toContain("Rezeptierkunde und Gerichtsmedizin");
  });
  it("two exams on one day are both named", () => {
    const r = sitting({ bank: "kenntnispruefung", examDate: "2027-03-10", now: at("2026-12-31") });
    expect(r.lines[0]).toContain("SIP4a und SIP5a");
  });
});

describe("client parse", () => {
  it("keeps a good answer and drops anything else", () => {
    const good = nearExamLine(input());
    expect(parseNearExamLine(JSON.parse(JSON.stringify(good)))).toEqual(good);
    const ask = nearExamLine(input({ examDate: null }));
    expect(parseNearExamLine(JSON.parse(JSON.stringify(ask)))).toEqual(ask);
    for (const bad of [null, 1, {}, { ...good, lines: [] }, { ...good, kind: "x" }, { ...good, days: "38" }, { ...good, cta: { label: "x", href: "https://evil.example" } }, { ...good, cta: { label: "x", href: "//evil.example" } }, { ...good, cta: { label: "", href: "/pricing" } }]) {
      expect(parseNearExamLine(bad)).toEqual({ state: "none" });
    }
  });
});

describe("5.4 the cancel line", () => {
  const cancel = (over: Partial<Parameters<typeof nearExamCancelLine>[0]> = {}) =>
    nearExamCancelLine({ now: at("2026-12-31"), bank: "kmp_innsbruck", examDate: STP, accessEndsAt: "2027-01-15T09:00:00Z", v2: true, ready, ...over });
  it("a sitting after the end of the access: the end, then the pass with price, 90 days and renewal", () => {
    const r = cancel()!;
    expect(r.de).toContain("15. Jänner 2027");
    expect(r.de).toContain("Prüfungspass");
    expect(r.de).toContain("59 €");
    expect(r.de).toMatch(/90 Tage/);
    expect(r.de).toMatch(/verlängert sich alle 90 Tage, bis Sie kündigen/);
    expect(r.en).toContain("15 January 2027");
    expect(r.en).toMatch(/renews every 90 days until you cancel/);
    expect(`${r.de} ${r.en}`).not.toMatch(PRESSURE);
  });
  it("a sitting inside the running access: says so, no plan, no price", () => {
    const r = cancel({ accessEndsAt: "2027-02-10T09:00:00Z" })!;
    expect(r.de).toContain("3. Februar 2027");
    expect(`${r.de} ${r.en}`).not.toMatch(/€|pass|\b90\b/i);
  });
  it.each([
    ["the access ends on the exam day", { accessEndsAt: "2027-02-03T09:00:00Z" }],
    ["the pass is not on sale", { ready: { ...ready, sitting_pass: false } }],
    ["the old offer", { v2: false }],
    ["more than 90 days after the end", { examDate: "2027-05-04" }],
    ["no date", { examDate: null }],
    ["no access end", { accessEndsAt: null }],
    ["an access end in the past", { accessEndsAt: "2026-12-30T09:00:00Z" }],
    ["not official", { examDate: "2027-02-04" }],
    ["past", { bank: "pharma", examDate: "2026-11-23" }],
  ] as Array<[string, Record<string, unknown>]>)("%s: no line", (_n, over) => {
    expect(cancel(over)).toBeNull();
  });
  it("one payment from the end of the access must reach the exam, for every distance", () => {
    for (let days = 0; days <= 120; days++) {
      const end = new Date(before(STP, days).getTime());
      const r = cancel({ now: at("2026-09-01"), accessEndsAt: end.toISOString() });
      const ok = days >= 1 && days <= 90 && passFit({ date: STP, lastDay: STP }, end).charges === 1;
      expect(r !== null, String(days)).toBe(ok);
    }
  });
});

describe("where the running access ends", () => {
  const sub = { status: "active", provider_status: "active", provider_state_verified: true, billing_cadence: "auto_renews" as const, access_active: true, cancel_at_period_end: false, expires_at: "2027-01-31T09:00:00Z", subscription_expires_at: "2027-01-31T09:00:00Z", next_charge_at: "2027-01-30T09:00:00Z" };
  const renews = { state: "renews" as const, renewing: 1, unknownRows: false };
  const cancelled = { state: "cancelled" as const, renewing: 0, unknownRows: false };
  it("a renewing plan ends where the paid period ends, never later", () => {
    expect(runningAccessEnd(sub, renews)).toBe("2027-01-30T09:00:00.000Z");
    expect(runningAccessEnd({ ...sub, expires_at: "2027-01-28T09:00:00Z", subscription_expires_at: "2027-01-28T09:00:00Z" }, renews)).toBe("2027-01-28T09:00:00.000Z");
  });
  it("a cancelled plan ends at Whop's end of the paid period; without that date nothing is said, our own date can be days late", () => {
    const c = { ...sub, provider_status: "canceling", cancel_at_period_end: true, next_charge_at: null };
    expect(runningAccessEnd(c, cancelled)).toBeNull();
    expect(runningAccessEnd({ ...c, paid_period_ends_at: "2027-01-30T09:00:00Z" }, cancelled)).toBe("2027-01-30T09:00:00.000Z");
  });
  it("monthly since 5 August, cancelled: Whop ends it on 1 February, our row says 5 February, the exam is on the 3rd: never called covered", () => {
    const end = "2027-02-05T09:00:00Z";
    const row = { ...sub, expires_at: end, subscription_expires_at: end };
    const line = (accessEndsAt: string | null) => nearExamCancelLine({ now: at("2027-01-10"), bank: "kmp_innsbruck", examDate: STP, accessEndsAt, v2: true, ready });
    // Before cancelling the next charge names the real end; after it, only a renewing pass still carries one.
    expect(line(runningAccessEnd({ ...row, next_charge_at: "2027-02-01T09:00:00Z" }, renews))!.de).toContain("bis 1. Februar 2027. Ab dann");
    expect(line(runningAccessEnd({ ...row, provider_status: "canceling", cancel_at_period_end: true, next_charge_at: null }, cancelled))).toBeNull();
  });
  it.each([
    ["not verified at Whop", { provider_state_verified: false }, renews],
    ["one-time", { billing_cadence: "one_time" as const }, renews],
    ["payment overdue", { provider_status: "past_due" }, renews],
    ["ended", { access_active: false }, renews],
    ["refunded", { status: "refunded" }, renews],
    ["no next charge", { next_charge_at: null }, renews],
    ["no end", { expires_at: null }, renews],
    ["other access outlasts the plan", { expires_at: "2027-06-01T00:00:00Z" }, renews],
    ["two renewing plans", {}, { ...renews, renewing: 2 }],
    ["an unread plan", {}, { ...renews, unknownRows: true }],
    ["state unknown", {}, { state: "unknown" as const, renewing: 0, unknownRows: true }],
  ])("%s: unknown, so no line", (_n, over, detail) => {
    expect(runningAccessEnd({ ...sub, ...over }, detail)).toBeNull();
  });
});

describe("copy file", () => {
  it("same keys, nothing typed that code owns, no dash, no pressure, German Sie", () => {
    expect(Object.keys(NEAR_EXAM_COPY.de).sort()).toEqual(Object.keys(NEAR_EXAM_COPY.en).sort());
    for (const lang of ["de", "en"] as const) for (const [key, text] of Object.entries(NEAR_EXAM_COPY[lang])) {
      expect(text, key).not.toMatch(/[–—!€]|EUR|\bdu\b|\bdein/i);
      expect(text.replace(/\{\w+\}/g, ""), key).not.toMatch(/\d{2,}/);
      expect(text, key).not.toMatch(/Prüfungspass|Monatsabo|Sitting Pass|Monthly plan/);
      expect(text, key).not.toMatch(PRESSURE);
    }
  });
});
