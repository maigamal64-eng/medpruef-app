import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, eqVal, type FakeCall, type FakeResult } from "../helpers/fake-supabase";

// a-pp-renew-build-1222, SPEC test 2 and main's four asks: 91 days per payment
// on the new plan, extending the current end; the old plan keeps its sitting
// rule; access never lapses before Whop's next charge (day 90). The clock is
// frozen; the atomic path runs a twin of grant_whop_paid_subscription_until.
const h = vi.hoisted(() => ({ handler: (() => ({})) as (call: unknown) => unknown, calls: [] as unknown[][] }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/webhook-logger", () => ({ logWebhookAttempt: vi.fn() }));
vi.mock("@/lib/paymentEvents", () => ({ logPaymentEvent: vi.fn(async () => true) }));
vi.mock("@/lib/reddit-capi", () => ({ sendRedditConversion: vi.fn() }));
vi.mock("@/lib/email/zoho", () => ({ sendZohoEmail: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/referral-exam-reward", () => ({ qualifyReferralOnActivity: vi.fn(), isReferralExamRewardEnabled: () => true }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () => { const { sb, calls } = createFakeSupabase((c) => h.handler(c) as FakeResult | undefined); h.calls.push(calls); return sb; },
}));

import { POST } from "@/app/api/webhooks/whop/route";
import { whopPlanToTier } from "@/lib/whop";
import { logPaymentEvent } from "@/lib/paymentEvents";
import { sendZohoEmail } from "@/lib/email/zoho";
import { dayAfterEnd } from "@/lib/pricing-v2/sitting-pass";
import { PASS_RENEWING_WINDOW_DAYS } from "@/lib/pricing-v2/pass-plans";
import { useWhopV1Secret, whopSigned } from "../helpers/whop-signed";

const USER = "00000000-0000-4000-8000-0000000000aa";
const NEW = "plan_TESTpass90";
const OLD = "plan_TESTpassOnce";
const MEM = "mem_TESTpass";
const DAY = 86_400_000;
const START = Date.parse("2026-12-28T10:00:00Z");
const iso = (t: number) => new Date(t).toISOString();

interface Row { id: string; user_id: string; tier: string; status: string; payment_provider: string; expires_at: string; started_at: string; provider_payment_id: string; amount_cents: number | null; currency: string; whop_membership_id: string | null; granted_payment_ids: Array<{ payment_id: string; added_months: number; granted_at: string; ends_at?: string }> }
let rows: Row[];
let claimed: Map<string, unknown>;
let owner: { id: string; email: string; tier: string; tier_expires_at: string | null; role: string; updated_at: string };

/** What grant_whop_paid_subscription_until does (supabase/migrations/20270103090000), refusals included. */
function until(a: { p_tier: string; p_payment_id: string; p_expires_at: string; p_added_months: number; p_membership_id: string | null; p_amount_cents: number }): FakeResult {
  const now = Date.now();
  const end = Date.parse(a.p_expires_at);
  const cap = new Date(now); cap.setUTCMonth(cap.getUTCMonth() + 4);
  if (end <= now + DAY || end > cap.getTime() || a.p_added_months < 1 || a.p_added_months > 3) return { error: { code: "22023", message: "Invalid paid grant arguments" } };
  const answer = (row: Row, mode: string, previous: string | null, replayed: boolean) =>
    ({ data: [{ mode, subscription_id: row.id, expires_at: row.expires_at, previous_expires_at: previous, replayed, entitlement_reconciled: true }] });
  const seen = rows.find((r) => r.granted_payment_ids.some((g) => g.payment_id === a.p_payment_id));
  if (seen) return answer(seen, "extended", seen.expires_at, true);
  const entry = { payment_id: a.p_payment_id, amount_cents: a.p_amount_cents, added_months: a.p_added_months, granted_at: iso(now), ends_at: a.p_expires_at };
  const live = rows.filter((r) => r.status === "active" && Date.parse(r.expires_at) > now).sort((x, y) => Date.parse(y.expires_at) - Date.parse(x.expires_at))[0];
  const previous = live?.expires_at ?? null;
  const final = iso(Math.max(live ? Date.parse(live.expires_at) : now, now) + (end - now));
  const row = live ?? { id: `sub_${rows.length + 1}`, user_id: USER, tier: a.p_tier, status: "active", payment_provider: "whop", started_at: iso(now), expires_at: final, provider_payment_id: a.p_payment_id, amount_cents: a.p_amount_cents, currency: "EUR", whop_membership_id: a.p_membership_id, granted_payment_ids: [] };
  if (!live) rows.push(row);
  row.expires_at = final; row.provider_payment_id = a.p_payment_id; row.granted_payment_ids = [...row.granted_payment_ids, entry];
  owner = { ...owner, tier: "pro", tier_expires_at: final };
  return answer(row, live ? "extended" : "inserted", previous, false);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  useWhopV1Secret();
  vi.stubEnv("WHOP_PLAN_SITTING_PASS", OLD);
  vi.stubEnv("WHOP_PLAN_SITTING_PASS_90D", NEW);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 403 })));
  rows = []; claimed = new Map(); h.calls = [];
  owner = { id: USER, email: "buyer@example.com", tier: "free", tier_expires_at: null, role: "user", updated_at: iso(START) };
  h.handler = ((c: FakeCall): FakeResult | undefined => {
    if (c.table === "processed_webhook_events" && c.op === "insert") {
      const { event_id: id, payload } = c.payload as { event_id: string; payload?: unknown };
      if (claimed.has(id)) return { error: { code: "23505", message: "duplicate key" } };
      claimed.set(id, payload ?? null);
      return { data: { event_id: id } };
    }
    if (c.table === "processed_webhook_events") {
      const id = String(eqVal(c, "event_id"));
      if (c.op === "update") claimed.set(id, (c.payload as { payload: unknown }).payload);
      return { data: c.op === "select" && claimed.has(id) ? { event_id: id, payload: claimed.get(id) } : null };
    }
    if (c.table === "users" && c.op === "select") return { data: owner };
    if (c.table === "users" && c.op === "update") { owner = { ...owner, ...(c.payload as object) }; return { data: [owner] }; }
    if (c.table === "subscriptions" && c.op === "select") return { data: c.single ? rows[0] ?? null : rows.filter((r) => eqVal(c, "status") === undefined || r.status === eqVal(c, "status")) };
    if (c.table === "subscriptions" && c.op === "insert") { const row = { id: `sub_${rows.length + 1}`, ...(c.payload as Omit<Row, "id">) }; rows.push(row); return { data: { id: row.id } }; }
    if (c.table === "subscriptions" && c.op === "update") { const row = rows.find((r) => r.id === eqVal(c, "id")); if (row) Object.assign(row, c.payload); return { data: row ? [{ id: row.id }] : [] }; }
    if ((c.table === "payment_events" || c.table === "mail_suppression") && c.op === "select") return { data: [] };
    if (c.table === "rpc:grant_whop_paid_subscription_until") return until(c.payload as Parameters<typeof until>[0]);
    if (c.table.startsWith("rpc:grant_whop_paid_subscription")) throw new Error("the pass never takes the months function");
    return {};
  }) as (call: unknown) => unknown;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const pay = async (id: string, plan: string | null, metadata: Record<string, string> | null) => {
  const data = { id, ...(plan ? { plan: { id: plan } } : {}), user: { email: "buyer@example.com" }, membership: { id: MEM }, metadata, amount_after_fees: 59, currency: "eur" };
  return POST(new NextRequest("https://medpruf.com/api/webhooks/whop", { method: "POST", ...whopSigned(JSON.stringify({ action: "payment.succeeded", data })) }));
};
const first = { medpruef_user_id: USER, tier: "sitting_pass" };
/** A renewal names the buyer by the membership pin; the test keeps the account id only. */
const renewal = { medpruef_user_id: USER };

describe.each([["atomic", "true"], ["fallback", "false"]])("grants on the %s path", (_name, atomic) => {
  beforeEach(() => vi.stubEnv("WHOP_ATOMIC_GRANTS_ENABLED", atomic));

  it("the first payment gives 91 days, whatever the sitting", async () => {
    for (const [i, day] of [["1", "2027-01-18"], ["2", "2027-09-01"]] as const) {
      rows = [];
      expect((await pay(`pay_first${i}`, NEW, { ...first, sitting_last_day: day })).status).toBe(200);
      expect(rows).toHaveLength(1);
      expect(rows[0].tier).toBe("sitting_pass");
      expect(rows[0].expires_at).toBe(iso(START + 91 * DAY));
      expect(rows[0].granted_payment_ids[0]).toMatchObject({ added_months: 3, ends_at: iso(START + 91 * DAY) });
    }
    expect(PASS_RENEWING_WINDOW_DAYS).toBe(91);
  });

  it("access never lapses before Whop's next charge, over five charges, each in the ledger", async () => {
    await pay("pay_c0", NEW, first);
    for (let n = 1; n <= 4; n++) {
      const charge = START + n * 90 * DAY;
      expect(Date.parse(rows[0].expires_at)).toBeGreaterThan(charge);
      const before = Date.parse(rows[0].expires_at);
      vi.setSystemTime(charge);
      expect((await pay(`pay_c${n}`, NEW, renewal)).status).toBe(200);
      expect(rows).toHaveLength(1);
      expect(Date.parse(rows[0].expires_at)).toBe(before + 91 * DAY);
      expect(Date.parse(owner.tier_expires_at!)).toBe(before + 91 * DAY);
    }
    expect(rows[0].granted_payment_ids.map((g) => g.payment_id)).toEqual(["pay_c0", "pay_c1", "pay_c2", "pay_c3", "pay_c4"]);
    // One spare day per payment, never less than Whop's paid period.
    expect(Date.parse(rows[0].expires_at) - (START + 5 * 90 * DAY)).toBe(5 * DAY);
  });

  it("a retried charge: inside the spare day it extends, after the end it starts a new 91 days", async () => {
    await pay("pay_r0", NEW, first);
    vi.setSystemTime(START + 90 * DAY + 20 * 3_600_000);
    await pay("pay_r1", NEW, renewal);
    expect(rows).toHaveLength(1);
    expect(rows[0].expires_at).toBe(iso(START + 182 * DAY));
    const late = START + 185 * DAY; // three days after that end
    vi.setSystemTime(late);
    await pay("pay_r2", NEW, renewal);
    expect(rows).toHaveLength(2);
    expect(rows[1].expires_at).toBe(iso(late + 91 * DAY));
  });

  it("91 days also across a February, where three calendar months are 89", async () => {
    const feb = Date.parse("2027-02-10T09:00:00Z");
    vi.setSystemTime(feb);
    await pay("pay_feb", NEW, first);
    expect(Date.parse(rows[0].expires_at) - feb).toBe(91 * DAY);
  });

  it("a payment on the old plan keeps the sitting rule, by env and by literal id", async () => {
    for (const [i, plan] of [OLD, "plan_bSCZfSHBD93ss"].entries()) {
      rows = [];
      await pay(`pay_old${i}`, plan, { ...first, sitting_last_day: "2027-02-06" });
      expect(rows[0].expires_at).toBe(dayAfterEnd("2027-02-06").toISOString());
      expect(rows[0].granted_payment_ids[0].added_months).toBe(2);
    }
  });

  it("a pass payment without a plan id gets the 91 days", async () => {
    await pay("pay_noplan", null, { ...first, sitting_last_day: "2027-01-18" });
    expect(rows[0].expires_at).toBe(iso(START + 91 * DAY));
  });

  it("a replay grants once", async () => {
    await pay("pay_same", NEW, first);
    const end = rows[0].expires_at;
    await pay("pay_same", NEW, first);
    claimed.clear(); // the claim was lost: the ledger still holds
    await pay("pay_same", NEW, first);
    expect(rows).toHaveLength(1);
    expect(rows[0].expires_at).toBe(end);
    expect(rows[0].granted_payment_ids).toHaveLength(1);
  });
});

describe("after the first payment", () => {
  const event = (action: string, data: Record<string, unknown>) =>
    POST(new NextRequest("https://medpruf.com/api/webhooks/whop", { method: "POST", ...whopSigned(JSON.stringify({ action, data })) }));
  beforeEach(() => { vi.stubEnv("WHOP_ATOMIC_GRANTS_ENABLED", "false"); vi.mocked(logPaymentEvent).mockClear(); vi.mocked(sendZohoEmail).mockClear(); });

  it("cancelled at Whop: access runs to the paid end, stops there, and nothing more is granted", async () => {
    await pay("pay_x0", NEW, first);
    const paidEnd = START + 90 * DAY;
    vi.setSystemTime(paidEnd - 60_000);
    expect(owner.tier).toBe("pro");
    expect(Date.parse(owner.tier_expires_at!)).toBeGreaterThan(Date.now());
    vi.setSystemTime(paidEnd);
    expect((await event("membership.deactivated", { id: MEM, user: { email: "buyer@example.com" } })).status).toBe(200);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("cancelled");
    expect(owner.tier).toBe("free");
  });

  it("a refund of the renewal takes that payment's time back and keeps the first one's", async () => {
    await pay("pay_y0", NEW, first);
    vi.setSystemTime(START + 90 * DAY);
    await pay("pay_y1", NEW, renewal);
    vi.setSystemTime(START + 90 * DAY + 3_600_000);
    expect((await event("refund.created", { id: "rfnd_y", payment: { id: "pay_y1" }, membership: { id: MEM } })).status).toBe(200);
    // Three calendar months from 28 Dec end on 28 Mar: over an hour later nothing is left of the first period.
    expect(rows[0].status).toBe("refunded");
    expect(owner.tier).toBe("free");
  });

  it("a failed renewal charge maps the pass by its plan id and takes the renewal dunning path", async () => {
    await pay("pay_z0", NEW, first);
    const end = rows[0].expires_at;
    vi.setSystemTime(START + 90 * DAY);
    const res = await event("payment.failed", { id: "pay_z1", status: "open", substatus: "failed", billing_reason: "subscription_cycle", plan: { id: NEW }, membership: { id: MEM }, user: { email: "buyer@example.com" }, metadata: null, recovery_url: null, total: 59, currency: "eur" });
    expect(res.status).toBe(200);
    const logged = vi.mocked(logPaymentEvent).mock.calls.map((c) => c[1]).filter((e) => e.paymentId === "pay_z1");
    expect(new Set(logged.map((e) => `${e.event}:${e.planId}`))).toEqual(new Set([`webhook_received:${NEW}`])); // never a first-purchase release
    expect(whopPlanToTier(NEW)).toBe("sitting_pass");
    const mail = vi.mocked(sendZohoEmail).mock.calls.map((c) => (c[0] as { subject: string }).subject);
    expect(mail).toEqual(["Aktion erforderlich: Ihre MedPrüf-Zahlung"]);
    expect(rows[0].expires_at).toBe(end);
  });
});
