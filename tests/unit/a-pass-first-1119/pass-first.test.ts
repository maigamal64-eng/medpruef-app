/**
 * a-pass-first-1119 acceptance: a sitting under 35 Vienna days away puts the
 * Sitting Pass card first; nothing else moves (recommended, highlight, totals,
 * checkout confirm step); the proof fields are written.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sanitizeEventData } from "@/lib/analytics-events";
import { nearSittingLine } from "@/app/pricing/_parts/plans";
import { sittingFit } from "@/lib/pricing-v2/fit";
import { V2_PLAN_ORDER, recommendTier } from "@/lib/pricing-v2/offer";
import { NEAR_SITTING_DAYS, isNearSitting, parseViewMeta, planOrderFor, sittingDistanceDays, viewMetadata } from "@/lib/pricing-v2/pass-first";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const NOW = new Date("2026-11-19T11:00:00Z");
const inDays = (n: number) => new Date(Date.parse("2026-11-19T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

describe("the 35 day rule (Vienna days)", () => {
  it("34 days: the pass card is first, the other three keep their order", () => {
    const d = sittingDistanceDays(inDays(34), NOW);
    expect(d).toBe(34);
    expect(planOrderFor(d)).toEqual(["sitting_pass", "flex_month", "half_year", "guarantee_ticket"]);
  });
  it("35 days: order unchanged", () => {
    const d = sittingDistanceDays(inDays(35), NOW);
    expect(d).toBe(35);
    expect(NEAR_SITTING_DAYS).toBe(35);
    expect(planOrderFor(d)).toEqual(V2_PLAN_ORDER);
  });
  it("no sitting known: order unchanged", () => {
    expect(sittingDistanceDays(null, NOW)).toBeNull();
    expect(sittingDistanceDays("not a day", NOW)).toBeNull();
    expect(planOrderFor(null)).toEqual(V2_PLAN_ORDER);
  });
  it("a sitting already past stays unchanged; today and the next day count as near", () => {
    expect(planOrderFor(sittingDistanceDays(inDays(-3), NOW))).toEqual(V2_PLAN_ORDER);
    expect(isNearSitting(sittingDistanceDays(inDays(0), NOW))).toBe(true);
    expect(isNearSitting(sittingDistanceDays(inDays(1), NOW))).toBe(true);
  });
  it("counts Vienna days: 23:30 UTC on 19 Nov is already 20 Nov in Vienna", () => {
    expect(sittingDistanceDays("2026-12-24", new Date("2026-11-19T23:30:00Z"))).toBe(34);
    expect(sittingDistanceDays("2026-12-24", new Date("2026-11-19T22:30:00Z"))).toBe(35);
  });
  it("a saved date with a time part reads as its day", () => {
    expect(sittingDistanceDays(`${inDays(10)}T00:00:00.000Z`, NOW)).toBe(10);
  });
  it("a pass the page cannot sell yet stays in place", () => {
    expect(planOrderFor(10, false)).toEqual(V2_PLAN_ORDER);
  });
});

describe("nothing but the order moves", () => {
  const sitting = { date: inDays(20), lastDay: inDays(20) };
  const options = { guard: true };
  it("sittingFit().recommended and every total are what fit.ts decides, with or without the order rule", () => {
    const fit = sittingFit(sitting, NOW, options);
    // the same call again after the order was computed: pure, identical
    planOrderFor(20);
    expect(sittingFit(sitting, NOW, options)).toEqual(fit);
    expect(fit.recommended).toBe("flex_month");
    expect(recommendTier({ kind: "sitting", ...sitting }, NOW, options)).toBe("flex_month");
    expect(fit.plans.flex_month.totalCents).toBe(2400);
    expect(fit.plans.sitting_pass.totalCents).toBe(5900);
    expect(fit.plans.half_year.totalCents).toBe(11900);
    expect(fit.plans.guarantee_ticket.totalCents).toBe(19900);
  });
  it("the order module does not import the fit rule or any copy", () => {
    const src = read("src/lib/pricing-v2/pass-first.ts").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(src).not.toMatch(/from "\.\/fit"/);
    expect(src).not.toMatch(/recommendTier|sittingFit\(/);
  });
  it("a saved date resolves to the official sitting's first day, the same match the preselect uses (no flip after the view event)", () => {
    const src = read("src/app/pricing/PricingClient.tsx");
    expect(src).toContain("sittingDistanceDays(match?.date ?? examDate, new Date())");
    expect(src).toMatch(/sittingOptions\(timingBank\)\.find\(\(o\) => o\.date === saved \|\| o\.lastDay === saved\)/);
  });
  it("the page still marks only the fit recommendation and shows every fit line", () => {
    const src = read("src/app/pricing/PricingClient.tsx");
    expect(src).toContain("featured={tier === recommended}");
    expect(src).toContain("fitLines(fit.plans[tier], lang)");
    expect(src).toMatch(/const recommended: V2Tier \| null = recommendedTiming \? recommendTier\(recommendedTiming, new Date\(\), fitOptions\) : null;/);
  });
  it("the one new line is on the pass card for a near sitting only, with no price claim", () => {
    const src = read("src/app/pricing/PricingClient.tsx");
    expect(src).toMatch(/tier === "sitting_pass" && isNearSitting\(sittingDays\) && passReady/);
    expect(src).toContain("data-pass-near-sitting>{nearSittingLine(lang)}<");
    for (const text of [nearSittingLine("de"), nearSittingLine("en")]) {
      expect(text).not.toMatch(/[–—]/);
      expect(text).not.toMatch(/günstig|billig|spar|cheap|save|best value|beste/i);
    }
  });
  it("the checkout confirm step is untouched by the order rule", () => {
    expect(read("src/app/pricing/_parts/CheckoutConfirmSheet.tsx")).not.toMatch(/pass-first|planOrder|sittingDays/);
  });
});

describe("proof data", () => {
  it("viewMetadata carries the distance and the tier shown first", () => {
    expect(viewMetadata(12)).toEqual({ sitting_days: 12, first_tier: "sitting_pass" });
    expect(viewMetadata(60)).toEqual({ sitting_days: 60, first_tier: "flex_month" });
    expect(viewMetadata(null)).toEqual({ sitting_days: null, first_tier: "flex_month" });
    expect(viewMetadata(12, false)).toEqual({ sitting_days: 12, first_tier: "flex_month" });
  });
  it("the pricing_view event keeps both fields through the tracker allowlist", () => {
    expect(sanitizeEventData("pricing_view", { sitting_days: 12, first_tier: "sitting_pass", email: "user-27205ca8@example.com" })).toEqual({ sitting_days: 12, first_tier: "sitting_pass" });
    expect(sanitizeEventData("pricing_view", { sitting_days: null, first_tier: "flex_month" })).toEqual({ first_tier: "flex_month" });
  });
  it("the checkout route keeps only well formed view data and writes it into the payment_events metadata", () => {
    expect(parseViewMeta({ sitting_days: 12, first_tier: "sitting_pass" })).toEqual({ sitting_days: 12, first_tier: "sitting_pass" });
    expect(parseViewMeta({ sitting_days: null, first_tier: "flex_month" })).toEqual({ sitting_days: null, first_tier: "flex_month" });
    expect(parseViewMeta({ sitting_days: 1.5, first_tier: "free" })).toEqual({});
    expect(parseViewMeta({ sitting_days: "12", first_tier: "<script>" })).toEqual({});
    expect(parseViewMeta({ sitting_days: 99999 })).toEqual({});
    expect(parseViewMeta(undefined)).toEqual({});
    const route = read("src/app/api/whop/checkout/route.ts");
    expect(route).toContain("const viewMeta = parseViewMeta(body?.view)");
    expect(route).toMatch(/\.\.\.opener,\n\s+\.\.\.viewMeta,/);
  });
  it("the page sends the view data with every checkout start and fires one pricing_view", () => {
    const src = read("src/app/pricing/PricingClient.tsx");
    expect(src.match(/view: viewMeta/g)).toHaveLength(2);
    expect(src).toContain('trackEvent("pricing_view", { ...viewMeta })');
  });
});
