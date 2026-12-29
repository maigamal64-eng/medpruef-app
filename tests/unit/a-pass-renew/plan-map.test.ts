import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall, type FakeResult } from "../helpers/fake-supabase";

// a-pp-renew-build-1222, SPEC test 1: the new plan sells and renews, the old
// one-time plan stays mapped and one-time, and the pass is not sold until the
// new env is set to a plan that is not the old one. Synthetic ids only.
const m = vi.hoisted(() => ({ client: vi.fn(), create: vi.fn() }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: vi.fn(async () => ({ userId: "u1" })), forgetGuardUser: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: m.client }));
vi.mock("@/lib/paymentEvents", () => ({ logPaymentEvent: vi.fn(async () => true) }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));

const NEW = "plan_TESTpass90";
const OLD = "plan_TESTpassOnce";
const LITERAL = "plan_bSCZfSHBD93ss";
const whop = (plan_id: string | null) => ({ tier: "sitting_pass", payment_provider: "whop", plan_id });

const fetchSpy = vi.fn(async () => new Response("{}", { status: 500 }));
beforeEach(() => {
  vi.resetModules();
  m.create.mockReset(); m.client.mockReset(); fetchSpy.mockClear();
  vi.stubGlobal("fetch", fetchSpy);
  vi.stubEnv("NEXT_PUBLIC_PRICING_V2", "true");
  vi.stubEnv("WHOP_PLAN_SITTING_PASS", ` ${OLD} `);
  vi.stubEnv("WHOP_PLAN_SITTING_PASS_90D", ` ${NEW} `);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("plan map", () => {
  it("both ids map to the pass; checkout sells the new one only", async () => {
    const w = await import("@/lib/whop");
    expect([w.whopPlanToTier(NEW), w.whopPlanToTier(OLD)]).toEqual(["sitting_pass", "sitting_pass"]);
    expect(w.tierToWhopPlan("sitting_pass")).toBe(NEW);
  });
  it("without the new env the pass has no plan to sell: never the old one", async () => {
    const w = await import("@/lib/whop");
    for (const v of ["", "   "]) {
      vi.stubEnv("WHOP_PLAN_SITTING_PASS_90D", v);
      expect(w.tierToWhopPlan("sitting_pass")).toBeNull();
    }
    expect(w.whopPlanToTier(OLD)).toBe("sitting_pass");
  });
  it("both plans charge 59 EUR", async () => {
    const w = await import("@/lib/whop");
    expect([w.expectedPlanPriceCents("sitting_pass", NEW), w.expectedPlanPriceCents("sitting_pass", OLD)]).toEqual([5900, 5900]);
  });
});

describe("cadence", () => {
  it("is decided by the plan id: new renews, old is one-time, none is unknown", async () => {
    const { classifySubscriptionCadence: c } = await import("@/lib/billing-cadence");
    expect([c(whop(NEW)), c(whop(OLD)), c(whop(LITERAL)), c(whop(null)), c(whop("plan_other"))])
      .toEqual(["auto_renews", "one_time", "one_time", "unknown", "unknown"]);
  });
  it("the old plan stays one-time even with its env gone", async () => {
    vi.stubEnv("WHOP_PLAN_SITTING_PASS", "");
    const { classifySubscriptionCadence: c } = await import("@/lib/billing-cadence");
    expect(c(whop(LITERAL))).toBe("one_time");
  });
  it("the offer states a 90 day cadence; only the ticket is one-time", async () => {
    const o = await import("@/lib/pricing-v2/offer");
    expect(o.V2_CADENCE_DAYS.sitting_pass).toBe(90);
    expect([o.isOneTimeV2("sitting_pass"), o.isOneTimeV2("guarantee_ticket")]).toEqual([false, true]);
  });
  it("the release guard reads renewing pass rows", async () => {
    // @ts-expect-error plain JS release kit
    const r = await import("../../../scripts/release/lib/renewal.mjs");
    expect(r.ONE_TIME_TIERS).not.toContain("sitting_pass");
    expect(r.RENEWALS_SQL).not.toContain("sitting_pass");
    expect(r.RENEWALS_SQL).toContain("guarantee_ticket");
  });
});

describe("readiness", () => {
  it("fails closed when the new env is unset, blank, the old env or the literal old id", async () => {
    const r = await import("@/lib/pricing-v2/readiness");
    const ready = (e: Record<string, string>) => [r.sittingPassReady(e), r.v2PlanReady("sitting_pass", e), r.v2Readiness(e).sitting_pass];
    const no = [false, false, false];
    expect(ready({})).toEqual(no);
    expect(ready({ WHOP_PLAN_SITTING_PASS_90D: "  " })).toEqual(no);
    expect(ready({ WHOP_PLAN_SITTING_PASS_90D: ` ${OLD}`, WHOP_PLAN_SITTING_PASS: OLD })).toEqual(no);
    expect(ready({ WHOP_PLAN_SITTING_PASS_90D: LITERAL })).toEqual(no);
    expect(ready({ WHOP_PLAN_SITTING_PASS_90D: NEW, WHOP_PLAN_SITTING_PASS: OLD })).toEqual([true, true, true]);
    expect(ready({ WHOP_PLAN_SITTING_PASS_90D: NEW })).toEqual([true, true, true]);
  });
  it("the sale stop ends the sale alone: the plan still maps, renews and verifies", async () => {
    const r = await import("@/lib/pricing-v2/readiness");
    const { v2ReadinessFromEnv } = await import("../../../scripts/release/lib/flip-readiness.mjs");
    for (const v of ["true", " TRUE "]) {
      const e = { WHOP_PLAN_SITTING_PASS_90D: NEW, SITTING_PASS_SALE_STOPPED: v };
      expect([r.sittingPassReady(e), v2ReadinessFromEnv(e).sitting_pass]).toEqual([false, false]);
    }
    for (const v of ["", "false"]) {
      const e = { WHOP_PLAN_SITTING_PASS_90D: NEW, SITTING_PASS_SALE_STOPPED: v };
      expect([r.sittingPassReady(e), v2ReadinessFromEnv(e).sitting_pass]).toEqual([true, true]);
    }
    vi.stubEnv("SITTING_PASS_SALE_STOPPED", "true");
    const w = await import("@/lib/whop");
    expect(w.whopPlanToTier(NEW)).toBe("sitting_pass");
    expect(w.tierToWhopPlan("sitting_pass")).toBe(NEW);
    m.client.mockReturnValue(createFakeSupabase((c: FakeCall): FakeResult => (c.table === "users" ? { data: { tier: "free", role: "user", tier_expires_at: null, email: "a@example.com" } } : { data: [] })).sb);
    vi.stubEnv("WHOP_API_KEY", "test-key");
    const { POST } = await import("@/app/api/whop/checkout/route");
    const { sittingOptions } = await import("@/lib/pricing-v2/sitting-pass");
    const s = sittingOptions("kenntnispruefung")[0];
    const res = await POST(new NextRequest("https://medpruf.com/api/whop/checkout", { method: "POST", body: JSON.stringify({ tier: "sitting_pass", sitting: { bank: s.bank, date: s.date } }) }));
    expect(res.status).toBe(409);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it("checkout answers 409 PLAN_NOT_READY before any Whop call, and sells the new plan once ready", async () => {
    const free = { tier: "free", role: "user", tier_expires_at: null, email: "a@example.com" };
    m.client.mockReturnValue(createFakeSupabase((c: FakeCall): FakeResult => (c.table === "users" ? { data: free } : { data: [] })).sb);
    vi.stubEnv("WHOP_API_KEY", "test-key");
    const { POST } = await import("@/app/api/whop/checkout/route");
    const { sittingOptions } = await import("@/lib/pricing-v2/sitting-pass");
    const s = sittingOptions("kenntnispruefung")[0];
    const buy = () => POST(new NextRequest("https://medpruf.com/api/whop/checkout", { method: "POST", body: JSON.stringify({ tier: "sitting_pass", sitting: { bank: s.bank, date: s.date } }) }));
    for (const v of ["", OLD, LITERAL]) {
      vi.stubEnv("WHOP_PLAN_SITTING_PASS_90D", v);
      const res = await buy();
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "PLAN_NOT_READY" });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.stubEnv("WHOP_PLAN_SITTING_PASS_90D", NEW);
    await buy();
    const sent = fetchSpy.mock.calls.map((c) => JSON.stringify(c)).join(" ");
    expect(sent).toContain(NEW);
    expect(sent).not.toContain(OLD);
  });
});

describe("renewal state of a pass row whose plan id was never logged", () => {
  const db = (row: Record<string, unknown>) => createFakeSupabase((c: FakeCall): FakeResult => (c.table === "subscriptions" ? { data: [row] } : { data: [] })).sb as never;
  const row = { tier: "sitting_pass", payment_provider: "whop", provider_payment_id: "pay_t", whop_membership_id: "mem_TESTpass" };
  const membership = (plan: string, extra: Record<string, unknown> = {}) => ({ id: "mem_TESTpass", plan: { id: plan }, status: "active", currency: "eur", formatted_renewal_price: "€59 / 90 days", renewal_period_end: "2027-03-28T10:00:00Z", ...extra });
  const detail = async (raw: unknown, r: Record<string, unknown> = row) => {
    const { loadRenewalDetail } = await import("@/lib/renewal-state");
    const { parseWhopBillingSnapshot } = await import("@/lib/whop-subscription-snapshot");
    const load = vi.fn(async (_pin: string | null, tier: string) => ({ snapshot: parseWhopBillingSnapshot(raw, { membershipId: "mem_TESTpass", tier }), status: raw ? 200 : 500 }));
    return { d: await loadRenewalDetail(db(r), "u1", load), load };
  };
  it("Whop shows the old plan: one-time", async () => {
    expect((await detail(membership(OLD, { status: "completed", formatted_renewal_price: null }))).d).toEqual({ state: "one_time", renewing: [], unknownRows: false });
    expect((await detail(membership(LITERAL))).d.state).toBe("one_time");
  });
  it("Whop shows the new plan: it renews, and a cancelled one is cancelled", async () => {
    expect((await detail(membership(NEW))).d).toEqual({ state: "renews", renewing: [{ pin: "mem_TESTpass", tier: "sitting_pass" }], unknownRows: false });
    expect((await detail(membership(NEW, { cancel_at_period_end: true }))).d.state).toBe("cancelled");
  });
  it("no answer, no pin or an unknown plan stays unknown", async () => {
    expect((await detail(null)).d.state).toBe("unknown");
    expect((await detail(membership("plan_other"))).d.state).toBe("unknown");
    const noPin = await detail(membership(OLD), { ...row, whop_membership_id: null });
    expect(noPin.d.state).toBe("unknown");
    expect(noPin.load).not.toHaveBeenCalled();
  });
  it("an unknown row of another tier is still never read at Whop", async () => {
    const other = await detail(membership(NEW), { ...row, tier: "first_month_19" });
    expect(other.d.state).toBe("unknown");
    expect(other.load).not.toHaveBeenCalled();
  });
});
