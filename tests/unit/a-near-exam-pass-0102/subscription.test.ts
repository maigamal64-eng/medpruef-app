/** GET /api/user/subscription carries the cancel line only while the switch is on; off, the answer and the reads are today's. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({ calls: [] as FakeCall[], provider: {} as Record<string, unknown> | null, examDate: "2027-02-03" as string | null, fail: false }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: "u1" }) }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: vi.fn() }));
vi.mock("@/lib/billing-cadence", async (orig) => ({ ...(await orig<typeof import("@/lib/billing-cadence")>()), loadRenewalOfferSuppression: async () => ({ suppressed: true }) }));
vi.mock("@/lib/whop-subscription-snapshot", () => ({ loadWhopBillingRead: async () => ({ snapshot: h.provider, status: h.provider ? 200 : 500 }), unknownBillingSnapshot: () => ({ billing_cadence: "unknown", next_charge_at: null, provider_state_verified: false }) }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => createFakeSupabase((c) => {
  h.calls.push(c);
  const row = { id: "sub_a", tier: "first_month_19", status: "active", started_at: "2026-12-16T00:00:00Z", expires_at: "2027-01-16T00:00:00Z", payment_provider: "whop", amount_cents: 1900, currency: "EUR", provider_payment_id: "pay_a", whop_membership_id: "mem_a" };
  if (c.table === "subscriptions") return { data: c.single ? row : [row] };
  if (c.table === "users" && c.columns === "active_exam, exam_date") return h.fail ? { error: { message: "boom" } } : { data: { active_exam: "kmp_innsbruck", exam_date: h.examDate } };
  if (c.table === "users") return { data: { tier: "pro", tier_expires_at: "2027-01-16T00:00:00Z" } };
  if (c.table === "payment_events") return { data: c.single ? { plan_id: "plan_redacted8f2b848b" } : [{ payment_id: "pay_a", plan_id: "plan_redacted8f2b848b" }] };
  return {};
}).sb }));
const { GET } = await import("@/app/api/user/subscription/route");
const run = async () => { h.calls = []; return (await GET(new NextRequest("https://medpruf.test/api/user/subscription"))).json(); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-31T10:00:00Z"));
  vi.stubEnv("NEXT_PUBLIC_PRICING_V2", "true"); vi.stubEnv("WHOP_PLAN_SITTING_PASS_90D", "plan_test_90d"); vi.stubEnv("SITTING_PASS_SALE_STOPPED", "");
  h.examDate = "2027-02-03"; h.fail = false;
  h.provider = { billing_cadence: "auto_renews", provider_status: "active", cancel_at_period_end: false, next_charge_at: "2027-01-15T00:00:00Z", next_charge_amount_cents: 1900, billing_interval_days: 30, provider_state_verified: true };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("the cancel line on the subscription answer", () => {
  it("switch off: no field and no extra read", async () => {
    const off = await run();
    expect(off).not.toHaveProperty("near_exam_cancel");
    const reads = h.calls.length;
    vi.stubEnv("NEAR_EXAM_LINE_ENABLED", "true");
    const { near_exam_cancel, ...rest } = await run();
    expect(near_exam_cancel).toBeTruthy();
    expect(rest).toEqual(off);
    expect(h.calls.length).toBe(reads + 1);
  });
  it("switch on: the end of the paid period, then the pass", async () => {
    vi.stubEnv("NEAR_EXAM_LINE_ENABLED", "true");
    const { near_exam_cancel: line } = await run();
    expect(line.de).toContain("15. Jänner 2027");
    expect(line.de).toContain("59 €");
    expect(line.en).toContain("15 January 2027");
  });
  it("no date, a failed read or an unread membership: no field, the card is unharmed", async () => {
    vi.stubEnv("NEAR_EXAM_LINE_ENABLED", "true");
    h.examDate = null;
    expect(await run()).not.toHaveProperty("near_exam_cancel");
    h.examDate = "2027-02-03"; h.fail = true;
    const failed = await run();
    expect(failed).not.toHaveProperty("near_exam_cancel");
    expect(failed.subscription.id).toBe("sub_a");
    h.fail = false; h.provider = null;
    expect(await run()).not.toHaveProperty("near_exam_cancel");
  });
});
