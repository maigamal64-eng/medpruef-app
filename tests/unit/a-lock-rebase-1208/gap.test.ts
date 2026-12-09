/**
 * a-lock-rebase-1208: the gap the 19 Nov fix left. A learner who closes the Whop tab and never lands back on
 * medpruf.com writes no checkout_return; the unpaid redirect must still free the pay buttons once the 10 minute
 * settle window has run, unless a payment is captured or pending for it. Status route, checkout POST and the
 * card-trial POST read one rule (unpaidCheckoutReleasedFor).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall, type FakeResult } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({ handler: (() => ({})) as (c: unknown) => unknown, calls: [] as unknown[], create: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
// a-u0-trust-1119: the checkout routes open Whop only when the ledger row is written (true).
vi.mock("@/lib/paymentEvents", async (orig) => ({ ...(await orig<typeof import("@/lib/paymentEvents")>()), logPaymentEvent: vi.fn(async () => true) }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: "44444444-4444-4444-8444-444444444444" }), isPaidAccess: () => false }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ allowed: true }), rateKey: () => "k", rateLimitHeaders: () => ({}) }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () => {
    const { sb, calls } = createFakeSupabase((c) => h.handler(c) as FakeResult | undefined);
    h.calls.push(calls);
    return sb;
  },
}));
vi.mock("@/lib/whop", async (orig) => ({ ...(await orig<typeof import("@/lib/whop")>()), createWhopCheckoutSession: h.create }));

import { CHECKOUT_SETTLE_MS, pendingCheckout, unpaidRedirectReleased, type PaymentSignalRow } from "@/lib/checkout-pending";

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const redirect = (min: number, tier = "flex_month") => ({ event: "checkout_redirected", created_at: ago(min), tier, checkout_session_id: "ch_1", reason: null, metadata: {} });
const hook = (name: string, min: number) => ({ event: "webhook_received", created_at: ago(min), tier: null, reason: null, metadata: { whop_event: name } });
let ledger: Array<Record<string, unknown>>;
let scoped: Array<Record<string, unknown>>;

function handler(c: FakeCall): FakeResult | undefined {
  if (c.table === "users") return { data: { id: "44444444-4444-4444-8444-444444444444", tier: "free", role: "user", tier_expires_at: null, email: "learner@example.com", email_verified_at: null } };
  if (c.table === "subscriptions" || c.table === "trials") return { data: [] };
  if (c.table === "user_events" && c.op === "select") throw new Error("a-lock-rebase-1208: the return is not read any more");
  if (c.table === "payment_events" && c.op === "select") {
    if (c.filters.some((f) => f.column === "metadata->>checkout_config_id")) return { data: scoped };
    if (c.filters.some((f) => f.column === "checkout_session_id")) return { data: [] };
    return { data: ledger };
  }
  return { data: [] };
}

beforeEach(() => {
  ledger = []; scoped = []; h.calls.length = 0; h.handler = handler as (c: unknown) => unknown;
  h.create.mockReset();
  h.create.mockResolvedValue({ id: "ch_2", purchaseUrl: "https://whop.com/checkout/plan_x/?session=ch_2", planId: "plan_x" });
});
afterEach(() => vi.unstubAllEnvs());

describe("pure rule", () => {
  const T = Date.parse("2026-12-07T11:52:00Z");
  const row = { event: "checkout_redirected", created_at: new Date(T).toISOString(), tier: "first_3mo_27", checkout_session_id: "ch_1" } as PaymentSignalRow;
  it("the 7 Dec case: left Whop, never came back, nothing paid: free after the settle window", () => {
    expect(pendingCheckout([row], T + CHECKOUT_SETTLE_MS - 1, 48 * 3600_000)).not.toBeNull();
    expect(unpaidRedirectReleased([row], T + CHECKOUT_SETTLE_MS - 1)).toBe(false);
    expect(unpaidRedirectReleased([row], T + CHECKOUT_SETTLE_MS)).toBe(true);
  });
  it("a 3-D Secure step, a pending capture or a held grant after the redirect keeps the lock", () => {
    for (const signal of [
      { event: "webhook_received", created_at: new Date(T + 60_000).toISOString(), metadata: { whop_event: "payment.requires_action" } },
      { event: "webhook_received", created_at: new Date(T + 60_000).toISOString(), metadata: { whop_event: "payment.pending" } },
      { event: "grant_failed", created_at: new Date(T + 60_000).toISOString(), reason: "amount_mismatch" },
    ] as PaymentSignalRow[]) expect(unpaidRedirectReleased([row, signal], T + 3600_000)).toBe(false);
  });
  it("a decline webhook alone does not keep the lock", () => {
    const declined = { event: "webhook_received", created_at: new Date(T + 60_000).toISOString(), metadata: { whop_event: "payment.failed" } } as PaymentSignalRow;
    expect(unpaidRedirectReleased([row, declined], T + 3600_000)).toBe(true);
  });
});

describe("status route", () => {
  const call = async () => {
    const { GET } = await import("@/app/api/whop/checkout/status/route");
    return (await GET(new NextRequest("https://medpruf.com/api/whop/checkout/status"))).json();
  };
  it("no return event at all, 11 minutes: pending null, no write", async () => {
    ledger = [redirect(11, "first_3mo_27")];
    expect((await call()).pending).toBeNull();
    expect(h.calls.flat().filter((c) => (c as FakeCall).op !== "select")).toHaveLength(0);
  });
  it("review M2: a released redirect younger than 24 h is reported as released (quiet verify line, buttons free)", async () => {
    ledger = [redirect(11, "first_3mo_27")];
    const body = await call();
    expect(body.pending).toBeNull();
    expect(body.released).toMatchObject({ tier: "first_3mo_27", reference: "ch_1", expired: false });
  });
  it("review M2: past 24 h nothing is reported any more", async () => {
    ledger = [redirect(25 * 60, "first_3mo_27")];
    const body = await call();
    expect(body.pending).toBeNull();
    expect(body.released).toBeNull();
  });
  it("review M2: a declined first purchase is not reported as released (the decline row releases, nothing to check)", async () => {
    ledger = [redirect(20), { event: "checkout_failed", created_at: ago(19), tier: "flex_month", reason: "card_declined", metadata: {} }];
    const body = await call();
    expect(body.pending).toBeNull();
    expect(body.released).toBeNull();
  });
  it("a payment captured for the checkout but not mapped to the learner keeps it pending", async () => {
    ledger = [redirect(40)];
    scoped = [hook("payment.succeeded", 35)];
    expect((await call()).pending).not.toBeNull();
  });
});

describe("card-trial POST guard", () => {
  async function post() {
    vi.stubEnv("CARD_TRIAL_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_CARD_TRIAL", "true");
    vi.stubEnv("WHOP_PLAN_FLEX_TRIAL", "plan_flex");
    vi.stubEnv("NOTES_TRIAL_ENABLED", "false");
    vi.stubEnv("REVERSE_TRIAL_ENABLED", "false");
    vi.stubEnv("NEXT_PUBLIC_REVERSE_TRIAL", "");
    vi.resetModules();
    const { POST } = await import("@/app/api/whop/trial/route");
    return POST(new NextRequest("https://medpruf.com/api/whop/trial", { method: "POST", headers: { "x-session-token": "t" } }));
  }
  it("5 minutes after an unpaid redirect: 409 CHECKOUT_PENDING", async () => {
    ledger = [redirect(5)];
    const res = await post();
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("CHECKOUT_PENDING");
  });
  it("15 minutes after, never came back, nothing paid: the trial checkout opens", async () => {
    ledger = [redirect(15)];
    const res = await post();
    expect(res.status).toBe(200);
    expect(h.create).toHaveBeenCalledTimes(1);
  });
  it("15 minutes after with a pending payment of that checkout: still 409", async () => {
    ledger = [redirect(15)];
    scoped = [hook("payment.pending", 12)];
    const res = await post();
    expect(res.status).toBe(409);
    expect(h.create).not.toHaveBeenCalled();
  });
});
