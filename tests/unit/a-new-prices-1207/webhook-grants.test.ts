import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall, type FakeResult } from "../helpers/fake-supabase";

// a-new-prices-1207 (harness copied from a-pricing-v2/webhook-grants): the Whop webhook grants the v2 plans by metadata tier or by
// their plan ids; the Sitting Pass ends the day after the chosen sitting
// (clamped, never open); 6 months grants 6 months per charge and the ticket
// exactly 12 months. Harness as tests/unit/api/whop-webhook.test.ts.
const h = vi.hoisted(() => ({ handler: (() => ({})) as (call: unknown) => unknown }));

vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/webhook-logger", () => ({ logWebhookAttempt: vi.fn() }));
vi.mock("@/lib/paymentEvents", () => ({ logPaymentEvent: vi.fn() }));
vi.mock("@/lib/reddit-capi", () => ({ sendRedditConversion: vi.fn() }));
vi.mock("@/lib/email/zoho", () => ({ sendZohoEmail: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/referral-exam-reward", () => ({ qualifyReferralOnActivity: vi.fn(), isReferralExamRewardEnabled: () => true }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () => {
    const { sb, calls } = createFakeSupabase((c) => h.handler(c) as FakeResult | undefined);
    (globalThis as { __fakeCalls?: unknown[][] }).__fakeCalls ??= [];
    (globalThis as { __fakeCalls?: unknown[][] }).__fakeCalls!.push(calls);
    return sb;
  },
}));

import { POST } from "@/app/api/webhooks/whop/route";
import { useWhopV1Secret, whopSigned } from "../helpers/whop-signed";

const USER = "573a6d8c-7871-4c77-8b88-d0748b7f4785";
const DAY = 86_400_000;

const allCalls = (): FakeCall[] => ((globalThis as { __fakeCalls?: FakeCall[][] }).__fakeCalls ?? []).flat();
const deliver = (data: unknown) => POST(new NextRequest("https://medpruf.com/api/webhooks/whop", {
  method: "POST",
  ...whopSigned(JSON.stringify({ action: "payment.succeeded", data })),
}));
const payment = (id: string, metadata: Record<string, string> | null, plan = "plan_x", amount = 59) => ({
  id, plan: { id: plan }, user: { email: "buyer@example.com" }, membership: { id: "mem_TESTv2" },
  metadata, amount_after_fees: amount, currency: "eur",
});

let claimed: Set<string>;
beforeEach(() => {
  useWhopV1Secret();
  process.env.WHOP_PLAN_FLEX_MONTH = "plan_flex";
  process.env.WHOP_PLAN_SITTING_PASS = "plan_pass";
  process.env.WHOP_PLAN_HALF_YEAR = "plan_half";
  process.env.WHOP_PLAN_GUARANTEE_TICKET = "plan_ticket";
  process.env.WHOP_PLAN_HALF_YEAR_119 = "plan_half_119";
  process.env.WHOP_PLAN_GUARANTEE_TICKET_199 = "plan_ticket_199";
  process.env.WHOP_AMOUNT_GUARD = "enforce";
  delete process.env.WHOP_ATOMIC_GRANTS_ENABLED;
  (globalThis as { __fakeCalls?: unknown[][] }).__fakeCalls = [];
  claimed = new Set();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 403 })));
  h.handler = ((c: FakeCall): FakeResult | undefined => {
    if (c.table === "processed_webhook_events" && c.op === "insert") {
      const { event_id: id, provider } = c.payload as { event_id: string; provider: string };
      const key = `${provider}:${id}`; // the amount alert claims the same payment id under its own provider
      if (claimed.has(key)) return { error: { code: "23505", message: "duplicate key" } };
      claimed.add(key);
      return { data: { event_id: id } };
    }
    if (c.table === "users" && c.op === "select") return { data: { id: USER, email: "buyer@example.com", tier: "free", tier_expires_at: null, role: "user" } };
    if (c.table === "subscriptions" && c.op === "select") return { data: [] };
    if (c.table === "subscriptions" && c.op === "insert") return { data: { id: "sub_new" } };
    if (c.table === "payment_events" && c.op === "select") return { data: [] };
    if (c.table.startsWith("rpc:grant_whop_paid_subscription")) return { data: [{ mode: "inserted", subscription_id: "sub_rpc", expires_at: new Date(Date.now() + 40 * DAY).toISOString(), previous_expires_at: null, replayed: false, entitlement_reconciled: true }] };
    return {};
  }) as (call: unknown) => unknown;
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ["WHOP_PLAN_FLEX_MONTH", "WHOP_PLAN_SITTING_PASS", "WHOP_PLAN_HALF_YEAR", "WHOP_PLAN_GUARANTEE_TICKET", "WHOP_PLAN_HALF_YEAR_119", "WHOP_PLAN_GUARANTEE_TICKET_199", "WHOP_AMOUNT_GUARD", "WHOP_ATOMIC_GRANTS_ENABLED"]) delete process.env[k];
});

const inserted = () => allCalls().find((c) => c.table === "subscriptions" && c.op === "insert")!.payload as {
  tier: string; expires_at: string; granted_payment_ids: Array<{ added_months: number }>;
};
const mismatchRows = () => allCalls().filter((c) => c.table === "user_events" && c.op === "insert" && (c.payload as { event_type?: string }).event_type === "whop_payment_amount_mismatch");

// WHOP_AMOUNT_GUARD=enforce in every case: a wrong expected amount would HOLD.
describe("old plan ids still grant, with no amount-mismatch event", () => {
  it("old 6 Monate plan at 100 and at the 80 percent floor of its own price", async () => {
    for (const [id, amount] of [["pay_OLDH1", 100], ["pay_OLDH2", 80]] as const) {
      (globalThis as { __fakeCalls?: unknown[][] }).__fakeCalls = [];
      const res = await deliver(payment(id, { medpruef_user_id: USER }, "plan_half", amount));
      expect((await res.json()).activated).toBe(true);
      expect(inserted().tier).toBe("half_year");
      expect(inserted().granted_payment_ids[0].added_months).toBe(6);
      expect(mismatchRows()).toHaveLength(0);
    }
  });
  it("old Garantie-Ticket plan at 179 and at the floor of its own price", async () => {
    for (const [id, amount] of [["pay_OLDT1", 179], ["pay_OLDT2", 143.2]] as const) {
      (globalThis as { __fakeCalls?: unknown[][] }).__fakeCalls = [];
      const res = await deliver(payment(id, { medpruef_user_id: USER, tier: "guarantee_ticket" }, "plan_ticket", amount));
      expect((await res.json()).activated).toBe(true);
      expect(inserted().tier).toBe("guarantee_ticket");
      expect(inserted().granted_payment_ids[0].added_months).toBe(12);
      expect(mismatchRows()).toHaveLength(0);
    }
  });
  it("learner 48e1837d's open offer plans: EUR 100 (plan_YJ2Oat856QCC4) and EUR 179 (plan_znhiLWEaEp8mt) grant as before", async () => {
    let res = await deliver(payment("pay_OFFER_H", { medpruef_user_id: USER, tier: "half_year" }, "plan_YJ2Oat856QCC4", 100));
    expect((await res.json()).activated).toBe(true);
    expect(inserted().tier).toBe("half_year");
    expect(mismatchRows()).toHaveLength(0);
    (globalThis as { __fakeCalls?: unknown[][] }).__fakeCalls = [];
    // 80 percent of the offer's own price: held if it were checked against 119.
    res = await deliver(payment("pay_OFFER_H80", { medpruef_user_id: USER, tier: "half_year" }, "plan_YJ2Oat856QCC4", 80));
    expect((await res.json()).activated).toBe(true);
    expect(mismatchRows()).toHaveLength(0);
    (globalThis as { __fakeCalls?: unknown[][] }).__fakeCalls = [];
    res = await deliver(payment("pay_OFFER_T", { medpruef_user_id: USER, tier: "guarantee_ticket" }, "plan_znhiLWEaEp8mt", 179));
    expect((await res.json()).activated).toBe(true);
    expect(inserted().tier).toBe("guarantee_ticket");
    expect(mismatchRows()).toHaveLength(0);
  });
});

describe("new plan ids grant at 119 and 199", () => {
  it("new 6 Monate plan by plan id (renewal, no metadata) at 119", async () => {
    const res = await deliver(payment("pay_NEWH1", { medpruef_user_id: USER }, "plan_half_119", 119));
    expect((await res.json()).activated).toBe(true);
    expect(inserted().tier).toBe("half_year");
    expect(inserted().granted_payment_ids[0].added_months).toBe(6);
    expect(mismatchRows()).toHaveLength(0);
  });
  it("new Garantie-Ticket plan at 199", async () => {
    const res = await deliver(payment("pay_NEWT1", { medpruef_user_id: USER, tier: "guarantee_ticket" }, "plan_ticket_199", 199));
    expect((await res.json()).activated).toBe(true);
    expect(inserted().tier).toBe("guarantee_ticket");
    expect(inserted().granted_payment_ids[0].added_months).toBe(12);
    expect(mismatchRows()).toHaveLength(0);
  });
  it("a new plan charged at the OLD floor (80 of 119) is held and alerted: the new price is enforced", async () => {
    await deliver(payment("pay_NEWH2", { medpruef_user_id: USER }, "plan_half_119", 80));
    expect(allCalls().find((c) => c.table === "subscriptions" && c.op === "insert")).toBeUndefined();
    expect(mismatchRows()).toHaveLength(1);
  });
});
