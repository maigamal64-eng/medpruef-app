import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall, type FakeResult } from "../helpers/fake-supabase";

// Whop v1 answers HTTP 400 "not authorized" to a memberships list without
// company_id (verify routes were provider_unavailable since mid-Nov 2026).
const USER = "22222222-2222-4222-8222-222222222222";
const sentry = vi.hoisted(() => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@sentry/nextjs", () => sentry);
vi.mock("@/lib/paymentEvents", () => ({ logPaymentEvent: vi.fn(), hashEmail: vi.fn() }));
vi.mock("@/lib/reddit-capi", () => ({ sendRedditConversion: vi.fn() }));
vi.mock("@/lib/referral-exam-reward", () => ({ qualifyReferralOnActivity: vi.fn() }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: "22222222-2222-4222-8222-222222222222", role: "user", tier: "free", tierExpiresAt: null }) }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ allowed: true }), rateKey: () => "synthetic", rateLimitHeaders: () => ({}) }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () =>
    createFakeSupabase((c: FakeCall): FakeResult | undefined => {
      if (c.table === "users" && c.op === "select") return { data: c.single ? { tier: "free", tier_expires_at: null, email: "synthetic@example.test" } : [{ id: USER }] };
      if (c.table === "subscriptions" && c.op === "select") return { data: [] };
      return {};
    }).sb,
}));

import { whopPlanQuery } from "@/lib/whop";
import { POST as checkoutVerify } from "@/app/api/whop/checkout/verify/route";
import { POST as trialVerify } from "@/app/api/whop/trial/verify/route";
import { verifyMentorCheckout } from "@/lib/mentor/credits/verify";
import { resetPackageCache } from "@/lib/mentor/credits/packages";

const urls: string[] = [];
function stubFetch() {
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    urls.push(String(input));
    return new Response(JSON.stringify({ data: [], page_info: { has_next_page: false, end_cursor: null }, total_count: 0 }), { status: 200 });
  }));
}
const membershipUrls = () => urls.filter((u) => u.includes("/memberships"));

beforeEach(() => {
  urls.length = 0;
  sentry.captureMessage.mockClear();
  sentry.captureException.mockClear();
  vi.stubEnv("WHOP_API_KEY", "k_synthetic");
  vi.stubEnv("WHOP_PLAN_FIRST_MONTH_19", "plan_paid");
  vi.stubEnv("WHOP_PLAN_NOTES_TRIAL", "plan_trial");
  vi.stubEnv("NOTES_TRIAL_ENABLED", "true");
  stubFetch();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("whopPlanQuery", () => {
  it("carries company_id and plan_ids, both encoded", () => {
    expect(whopPlanQuery("plan_a", "biz_b")).toBe("company_id=biz_b&plan_ids=plan_a");
    expect(whopPlanQuery(" plan a ", " biz/b ")).toBe("company_id=biz%2Fb&plan_ids=plan%20a");
  });
  it("returns null for a missing, empty or whitespace company id", () => {
    expect(whopPlanQuery("plan_a", null)).toBeNull();
    expect(whopPlanQuery("plan_a", "")).toBeNull();
    expect(whopPlanQuery("plan_a", "   ")).toBeNull();
  });
  it("reads WHOP_COMPANY_ID from the environment by default", () => {
    vi.stubEnv("WHOP_COMPANY_ID", "biz_env");
    expect(whopPlanQuery("plan_a")).toBe("company_id=biz_env&plan_ids=plan_a");
    vi.stubEnv("WHOP_COMPANY_ID", "");
    expect(whopPlanQuery("plan_a")).toBeNull();
  });
});

describe("checkout verify", () => {
  const req = () => new NextRequest("https://x/api/whop/checkout/verify", { method: "POST", body: JSON.stringify({ tier: "first_month_19" }) });
  it("requests memberships with company_id and plan_ids", async () => {
    vi.stubEnv("WHOP_COMPANY_ID", "biz_synthetic");
    await checkoutVerify(req());
    const u = new URL(membershipUrls()[0]);
    expect(u.searchParams.get("company_id")).toBe("biz_synthetic");
    expect(u.searchParams.get("plan_ids")).toBe("plan_paid");
  });
  it.each(["", "  "])("answers provider_unavailable without any memberships fetch when the company id is %j", async (v) => {
    vi.stubEnv("WHOP_COMPANY_ID", v);
    const res = await checkoutVerify(req());
    expect(await res.json()).toEqual({ granted: false, reason: "provider_unavailable" });
    expect(membershipUrls()).toHaveLength(0);
    expect(sentry.captureMessage).toHaveBeenCalledTimes(1);
  });
});

describe("trial verify", () => {
  const req = () => new NextRequest("https://x/api/whop/trial/verify", { method: "POST", headers: { "x-session-token": "t" } });
  it("requests memberships with company_id and plan_ids", async () => {
    vi.stubEnv("WHOP_COMPANY_ID", "biz_synthetic");
    await trialVerify(req());
    const u = new URL(membershipUrls()[0]);
    expect(u.searchParams.get("company_id")).toBe("biz_synthetic");
    expect(u.searchParams.get("plan_ids")).toBe("plan_trial");
  });
  it("answers provider_unavailable without any memberships fetch when the company id is missing", async () => {
    vi.stubEnv("WHOP_COMPANY_ID", "");
    const res = await trialVerify(req());
    expect(await res.json()).toEqual({ granted: false, reason: "provider_unavailable" });
    expect(membershipUrls()).toHaveLength(0);
    expect(sentry.captureMessage).toHaveBeenCalledTimes(1);
    expect(sentry.captureException).not.toHaveBeenCalled();
  });
});

describe("mentor checkout verify", () => {
  const SESSION = "88888888-8888-4888-8888-888888888888";
  const NOW = Date.parse("2026-10-10T12:00:00Z");
  const PURCHASE = { checkout_session_id: SESSION, whop_checkout_session_id: "ch_1", user_id: USER, package_id: "mentor_basis", created_at: new Date(NOW - 120_000).toISOString(), expires_at: new Date(NOW + 86400000).toISOString(), status: "pending", payment_id: null, lot_id: null, granted_micro: null };
  const PKG_ROWS = [{ package_id: "mentor_basis", kind: "subscription", grant_micro: 750000, period_days: 30, expiry_days: 33, price_eur_cents: 490, active: true, provisional: true, sort: 10, note: null }];
  const deps = (companyId: string | null) => {
    resetPackageCache();
    const { sb } = createFakeSupabase((c) => {
      if (c.table === "ai_credit_package") return { data: PKG_ROWS };
      if (c.table === "ai_mentor_purchase") return { data: PURCHASE };
      if (c.table === "ai_credit_lot") return { data: [] };
      return {};
    });
    return { db: sb as never, apiKey: "k", companyId, env: { WHOP_PLAN_MENTOR_BASIS: "plan_b" }, now: () => NOW };
  };
  it("requests memberships with company_id and plan_ids", async () => {
    await verifyMentorCheckout(deps("biz_synthetic"), USER, null, SESSION);
    const u = new URL(membershipUrls()[0]);
    expect(u.searchParams.get("company_id")).toBe("biz_synthetic");
    expect(u.searchParams.get("plan_ids")).toBe("plan_b");
  });
  it.each([null, "", " "])("stays pending without any memberships fetch when the company id is %j", async (v) => {
    expect(await verifyMentorCheckout(deps(v), USER, null, SESSION)).toBe("pending");
    expect(urls).toHaveLength(0);
    expect(sentry.captureMessage).toHaveBeenCalledTimes(1);
  });
});
