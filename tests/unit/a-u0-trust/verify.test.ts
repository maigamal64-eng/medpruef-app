/**
 * a-u0-trust-1119 (review M2): POST /api/whop/checkout/verify can grant before
 * the webhook. Under WHOP_LEDGER_MATCH=enforce it grants only a payment whose
 * ch_ id our ledger shows this learner opened for this tier; membership
 * metadata naming the caller is not enough. shadow keeps today's behaviour.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, eqVal, type FakeCall } from "../helpers/fake-supabase";

const USER = "22222222-2222-4222-8222-222222222222";
const OPENER = "33333333-3333-4333-8333-333333333333";
const h = vi.hoisted(() => ({
  owner: {} as Record<string, unknown>,
  ledger: [] as unknown[],
  calls: [] as unknown[],
  claims: new Set<string>(),
}));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/paymentEvents", () => ({ logPaymentEvent: vi.fn(async () => true), hashEmail: vi.fn(() => "hash_synthetic") }));
vi.mock("@/lib/reddit-capi", () => ({ sendRedditConversion: vi.fn() }));
vi.mock("@/lib/after-response", () => ({ afterResponse: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: USER }) }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ allowed: true }), rateKey: () => "k", rateLimitHeaders: () => ({}) }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => createFakeSupabase((c: FakeCall) => {
  h.calls.push(c);
  if (c.table === "user_events" && c.op === "select") return { data: [] };
  if (c.table === "users" && c.op === "select") return { data: c.single ? h.owner : [{ id: USER }] };
  if (c.table === "users" && c.op === "update") { h.owner = { ...h.owner, ...(c.payload as object) }; return { data: { id: USER } }; }
  if (c.table === "subscriptions" && c.op === "select") return { data: [] };
  if (c.table === "subscriptions" && c.op === "insert") return { data: { id: "sub_synthetic" } };
  if (c.table === "processed_webhook_events" && c.op === "insert") {
    const p = c.payload as { provider: string; event_id: string };
    const key = `${p.provider}:${p.event_id}`;
    if (h.claims.has(key)) return { error: { code: "23505", message: "duplicate" } };
    h.claims.add(key);
    return { data: { event_id: p.event_id } };
  }
  if (c.table === "payment_events" && c.op === "select") {
    if (eqVal(c, "event") === "checkout_session_created" && eqVal(c, "checkout_session_id") === "ch_syn") return { data: h.ledger };
    return { data: [] };
  }
  return {};
}).sb }));

import { POST } from "@/app/api/whop/checkout/verify/route";

const PLAN = "plan_redacted4b0850d6";
const recent = () => new Date(Date.now() - 3600_000).toISOString();
const req = () => new NextRequest("https://x/api/whop/checkout/verify", { method: "POST", body: JSON.stringify({ tier: "first_month_19" }) });
const calls = () => h.calls as FakeCall[];
const proClaims = () => calls().filter((c) => c.table === "processed_webhook_events" && c.op === "insert" && (c.payload as { provider: string }).provider === "whop");
const grants = () => calls().filter((c) => c.table === "subscriptions" && c.op !== "select");

/** Whop lists this caller's membership (metadata names the caller) and its paid payment from ch_syn. */
function stubWhop(payment: Record<string, unknown> = {}) {
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    if (input.includes("/memberships")) {
      return new Response(JSON.stringify({ data: [{ id: "mem_syn", status: "active", plan: { id: PLAN }, metadata: { medpruef_user_id: USER }, created_at: recent() }], page_info: { end_cursor: "c", has_next_page: false } }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: [{ id: "pay_syn", status: "paid", membership: { id: "mem_syn" }, checkout_configuration_id: "ch_syn", created_at: recent(), final_amount: 19, currency: "eur", ...payment }], page_info: { end_cursor: "c", has_next_page: false } }), { status: 200 });
  }));
}

beforeEach(() => {
  h.owner = { tier: "free", role: "user", tier_expires_at: null, email: "synthetic@example.test" };
  h.ledger = [];
  h.calls = [];
  h.claims = new Set();
  vi.stubEnv("WHOP_API_KEY", "k_synthetic");
  vi.stubEnv("WHOP_PLAN_FIRST_MONTH_19", PLAN);
  vi.stubEnv("WHOP_COMPANY_ID", "biz_synthetic");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("checkout verify under WHOP_LEDGER_MATCH=enforce", () => {
  beforeEach(() => { vi.stubEnv("WHOP_LEDGER_MATCH", "enforce"); });

  it("another account opened the ch_ (metadata names the caller): no claim, no grant", async () => {
    h.ledger = [{ user_id: OPENER, tier: "first_month_19", plan_id: PLAN, metadata: {} }];
    stubWhop();
    expect(await (await POST(req())).json()).toMatchObject({ granted: false, reason: "payment_unmatched", payment_ref: "pay_syn", held: "ledger_mismatch" });
    expect(proClaims()).toEqual([]);
    expect(grants()).toEqual([]);
  });

  it("a ch_ we never opened, or a payment with no ch_ id: no claim, no grant", async () => {
    stubWhop();
    expect(await (await POST(req())).json()).toMatchObject({ granted: false, held: "ledger_mismatch" });
    stubWhop({ checkout_configuration_id: undefined });
    expect(await (await POST(req())).json()).toMatchObject({ granted: false, held: "ledger_mismatch" });
    expect(proClaims()).toEqual([]);
  });

  it("the caller opened the ch_ for a different tier: no grant", async () => {
    h.ledger = [{ user_id: USER, tier: "first_3mo_27", plan_id: "plan_other", metadata: {} }];
    stubWhop();
    expect(await (await POST(req())).json()).toMatchObject({ granted: false, held: "ledger_mismatch" });
    expect(grants()).toEqual([]);
  });

  it("the caller opened the ch_ for this tier: claimed and granted as before", async () => {
    h.ledger = [{ user_id: USER, tier: "first_month_19", plan_id: PLAN, metadata: {} }];
    stubWhop();
    expect(await (await POST(req())).json()).toMatchObject({ granted: true });
    expect(proClaims()).toHaveLength(1);
  });
});

describe("checkout verify in shadow (default)", () => {
  it("grants on the metadata match exactly as today, with no ledger read", async () => {
    h.ledger = [{ user_id: OPENER, tier: "first_month_19", plan_id: PLAN, metadata: {} }];
    stubWhop();
    expect(await (await POST(req())).json()).toMatchObject({ granted: true });
    expect(calls().some((c) => c.table === "payment_events" && eqVal(c, "event") === "checkout_session_created")).toBe(false);
  });
});
