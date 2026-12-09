/**
 * a-u0-trust-1119: the checkout_session_created row is the ledger the webhook
 * matches a first payment against, so /api/whop/checkout and /api/whop/trial
 * hand out a Whop URL only after that row is written. A failed write answers
 * 503 with no URL and no checkout_redirected (the pending guard stays free).
 */
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall, type FakeResult } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({ log: vi.fn(), create: vi.fn(), handler: (() => ({})) as (c: unknown) => unknown }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/paymentEvents", () => ({ logPaymentEvent: h.log }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: "66666666-6666-4666-8666-666666666666" }), isPaidAccess: () => false, forgetGuardUser: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ allowed: true }), rateKey: () => "k", rateLimitHeaders: () => ({}) }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => createFakeSupabase((c) => h.handler(c) as FakeResult).sb }));
vi.mock("@/lib/whop", async (orig) => ({ ...(await orig<typeof import("@/lib/whop")>()), tierToWhopPlan: (t: string) => `plan_${t}`, createWhopCheckoutSession: h.create }));

const U = "66666666-6666-4666-8666-666666666666";
const req = (path: string, body: unknown) => new NextRequest(`https://medpruf.com${path}`, { method: "POST", body: JSON.stringify(body) });
const events = () => h.log.mock.calls.map((c) => c[1] as { event: string; reason?: string; checkoutSessionId?: string });

/** The ledger insert fails; every other funnel row is written. */
const ledgerFails = () => h.log.mockImplementation(async (_sb: unknown, e: { event: string }) => e.event !== "checkout_session_created");

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  h.log.mockResolvedValue(true);
  h.create.mockResolvedValue({ id: "ch_ledger1", purchaseUrl: "https://whop.com/checkout/plan_x/?session=ch_ledger1", planId: "plan_x" });
  vi.stubEnv("NOTES_TRIAL_ENABLED", "true");
  h.handler = (raw) => {
    const c = raw as FakeCall;
    if (c.table === "users") return { data: { id: U, tier: "free", role: "user", tier_expires_at: null, email: null } };
    return { data: [] };
  };
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/whop/checkout", () => {
  const post = async () => (await import("@/app/api/whop/checkout/route")).POST(req("/api/whop/checkout", { tier: "first_month_19" }));

  it("the ledger row written: the URL is returned as before", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, sessionId: "ch_ledger1" });
    expect(events().map((e) => e.event)).toEqual(["checkout_session_created", "checkout_redirected"]);
  });

  it("the ledger row not written: 503, no URL, no checkout_redirected, a checkout_failed row naming it", async () => {
    ledgerFails();
    const res = await post();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toMatchObject({ code: "CHECKOUT_LEDGER_UNAVAILABLE" });
    expect(body.purchaseUrl).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("ch_ledger1");
    expect(events().map((e) => e.event)).toEqual(["checkout_session_created", "checkout_failed"]);
    expect(events()[1]).toMatchObject({ reason: "ledger_write_failed", checkoutSessionId: "ch_ledger1" });
  });

  it("a logger that answers nothing counts as not written (only true opens the URL)", async () => {
    h.log.mockResolvedValue(undefined);
    expect((await post()).status).toBe(503);
  });
});

describe("POST /api/whop/trial", () => {
  const post = async () => (await import("@/app/api/whop/trial/route")).POST(req("/api/whop/trial", {}));

  it("the ledger row written: the URL is returned as before", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, sessionId: "ch_ledger1" });
  });

  it("the ledger row not written: 503, no URL, no checkout_redirected", async () => {
    ledgerFails();
    const res = await post();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.purchaseUrl).toBeUndefined();
    expect(events().map((e) => e.event)).toEqual(["checkout_session_created", "checkout_failed"]);
    expect(events()[1]).toMatchObject({ reason: "ledger_write_failed" });
  });
});
