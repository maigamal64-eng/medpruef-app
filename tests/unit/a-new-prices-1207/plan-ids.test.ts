import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// a-new-prices-1207: 6 Monate 119 and Garantie-Ticket 199 for new buyers; the
// old plan ids (and the open 100 / 179 offer) keep mapping and keep their own
// expected amount. Expected amount is per plan id, never per tier.
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));

import { whopPlanToTier, tierToWhopPlan, expectedPlanPriceCents } from "@/lib/whop";
import { checkProPaymentAmount, decideAmountGuard } from "@/lib/whop-amount-guard";
import { TIERS as CT } from "@/lib/content-truth";
import { TIERS as NP } from "@/lib/nowpayments";
import { classifySubscriptionCadence } from "@/lib/billing-cadence";

const KEYS = ["WHOP_PLAN_HALF_YEAR", "WHOP_PLAN_GUARANTEE_TICKET", "WHOP_PLAN_HALF_YEAR_119", "WHOP_PLAN_GUARANTEE_TICKET_199"];
beforeEach(() => {
  process.env.WHOP_PLAN_HALF_YEAR = "plan_half_old";
  process.env.WHOP_PLAN_GUARANTEE_TICKET = "plan_ticket_old";
});
afterEach(() => { for (const k of KEYS) delete process.env[k]; });

describe("one price source", () => {
  it("catalogue prices are 119 and 199, both price tables agree", () => {
    expect(CT.half_year.price_cents).toBe(11900);
    expect(CT.guarantee_ticket.price_cents).toBe(19900);
    expect(NP.half_year.priceCents).toBe(CT.half_year.price_cents);
    expect(NP.guarantee_ticket.priceCents).toBe(CT.guarantee_ticket.price_cents);
    expect([CT.flex_month.price_cents, CT.sitting_pass.price_cents]).toEqual([2400, 5900]);
  });
});

describe("plan id map", () => {
  it("old and new plan ids both map to the same tiers", () => {
    process.env.WHOP_PLAN_HALF_YEAR_119 = "plan_half_119";
    process.env.WHOP_PLAN_GUARANTEE_TICKET_199 = "plan_ticket_199";
    expect(["plan_half_old", "plan_half_119"].map(whopPlanToTier)).toEqual(["half_year", "half_year"]);
    expect(["plan_ticket_old", "plan_ticket_199"].map(whopPlanToTier)).toEqual(["guarantee_ticket", "guarantee_ticket"]);
  });
  it("checkout picks the new plan id when its env is set", () => {
    process.env.WHOP_PLAN_HALF_YEAR_119 = " plan_half_119 ";
    process.env.WHOP_PLAN_GUARANTEE_TICKET_199 = "plan_ticket_199";
    expect(tierToWhopPlan("half_year")).toBe("plan_half_119");
    expect(tierToWhopPlan("guarantee_ticket")).toBe("plan_ticket_199");
  });
  it("checkout falls back to the old plan id when the new env is unset or blank", () => {
    expect(tierToWhopPlan("half_year")).toBe("plan_half_old");
    expect(tierToWhopPlan("guarantee_ticket")).toBe("plan_ticket_old");
    process.env.WHOP_PLAN_HALF_YEAR_119 = "  ";
    expect(tierToWhopPlan("half_year")).toBe("plan_half_old");
  });
  it("the cadence of the new plans matches the old ones", () => {
    expect(classifySubscriptionCadence({ tier: "half_year", payment_provider: "whop", plan_id: "plan_half_119" })).toBe("auto_renews");
    expect(classifySubscriptionCadence({ tier: "guarantee_ticket", payment_provider: "whop", plan_id: "plan_ticket_199" })).toBe("one_time");
  });
});

describe("expected amount per plan id", () => {
  it("old plan ids expect their own price, new and unknown plans the catalogue price", () => {
    process.env.WHOP_PLAN_HALF_YEAR_119 = "plan_half_119";
    process.env.WHOP_PLAN_GUARANTEE_TICKET_199 = "plan_ticket_199";
    expect(expectedPlanPriceCents("half_year", "plan_half_old")).toBe(10000);
    expect(expectedPlanPriceCents("guarantee_ticket", "plan_ticket_old")).toBe(17900);
    expect(expectedPlanPriceCents("half_year", "plan_YJ2Oat856QCC4")).toBe(10000);
    expect(expectedPlanPriceCents("guarantee_ticket", "plan_znhiLWEaEp8mt")).toBe(17900);
    expect(expectedPlanPriceCents("half_year", "plan_half_119")).toBe(11900);
    expect(expectedPlanPriceCents("guarantee_ticket", "plan_ticket_199")).toBe(19900);
    expect(expectedPlanPriceCents("half_year", null)).toBe(11900);
    expect(expectedPlanPriceCents("flex_month", "plan_half_old")).toBe(2400);
  });
  it("old plans pass at 100 and 179 and are checked against their own price, not the tier's", () => {
    expect(checkProPaymentAmount({ tier: "half_year", planId: "plan_YJ2Oat856QCC4", paidCents: 10000, currency: "eur" })).toEqual({ ok: true });
    expect(checkProPaymentAmount({ tier: "guarantee_ticket", planId: "plan_znhiLWEaEp8mt", paidCents: 17900, currency: "eur" })).toEqual({ ok: true });
    // 80 percent of the OLD price passes (it would fail against 119 / 199) ...
    expect(checkProPaymentAmount({ tier: "half_year", planId: "plan_half_old", paidCents: 8000, currency: "eur" })).toEqual({ ok: true });
    expect(checkProPaymentAmount({ tier: "guarantee_ticket", planId: "plan_ticket_old", paidCents: 14320, currency: "eur" })).toEqual({ ok: true });
    // ... and a short charge on an old plan names the old price.
    expect(checkProPaymentAmount({ tier: "half_year", planId: "plan_half_old", paidCents: 7900, currency: "eur" })).toMatchObject({ ok: false, cause: "under_price", priceCents: 10000, minCents: 8000 });
  });
  it("new plans pass at 119 and 199 and refuse a charge below 80 percent of them", () => {
    process.env.WHOP_PLAN_HALF_YEAR_119 = "plan_half_119";
    process.env.WHOP_PLAN_GUARANTEE_TICKET_199 = "plan_ticket_199";
    expect(checkProPaymentAmount({ tier: "half_year", planId: "plan_half_119", paidCents: 11900, currency: "eur" })).toEqual({ ok: true });
    expect(checkProPaymentAmount({ tier: "guarantee_ticket", planId: "plan_ticket_199", paidCents: 19900, currency: "eur" })).toEqual({ ok: true });
    expect(checkProPaymentAmount({ tier: "half_year", planId: "plan_half_119", paidCents: 9400, currency: "eur" })).toMatchObject({ ok: false, priceCents: 11900, minCents: 9520 });
    expect(decideAmountGuard({ tier: "guarantee_ticket", planId: "plan_ticket_199", paidCents: 15000, currency: "eur" }, "enforce").action).toBe("hold");
  });
  it("a call without a plan id keeps today's per-tier rule", () => {
    expect(checkProPaymentAmount({ tier: "first_month_19", paidCents: 1900, currency: "eur" })).toEqual({ ok: true });
  });
});
