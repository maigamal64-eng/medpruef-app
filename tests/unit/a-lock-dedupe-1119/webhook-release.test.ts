/**
 * a-lock-dedupe-1119 rule 1 and 4: the webhook releases the pending lock for EVERY first-purchase
 * decline (not only card trials), once, and never while a payment is captured or pending capture.
 * Harness copied from a-trial-decline-mail. Dry run: sendZohoEmail is a mock.
 */
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, eqVal, type FakeCall, type FakeResult } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({ handler: (() => ({})) as (call: unknown) => unknown, sendZohoEmail: vi.fn(), logPaymentEvent: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/webhook-logger", () => ({ logWebhookAttempt: vi.fn() }));
vi.mock("@/lib/paymentEvents", () => ({ logPaymentEvent: h.logPaymentEvent }));
vi.mock("@/lib/reddit-capi", () => ({ sendRedditConversion: vi.fn() }));
vi.mock("@/lib/email/zoho", () => ({ sendZohoEmail: h.sendZohoEmail }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => createFakeSupabase((c) => h.handler(c) as FakeResult | undefined).sb }));

import { POST } from "@/app/api/webhooks/whop/route";

const V1_HEX = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const LEARNER = "5ff431be-2e41-4589-81ce-6da35e69ab94";
const MEMBERSHIP = "mem_1suK4LOCK0001";

const failed = (over: Record<string, unknown> = {}) => ({
  id: "pay_LOCK0001", status: "open", substatus: "failed", billing_reason: "subscription_create",
  checkout_configuration_id: "ch_1", plan: { id: "plan_flex" }, membership: { id: MEMBERSHIP }, member: { id: "mber_LOCK0001" }, user: { email: "payer@example.com" },
  metadata: null, recovery_url: null, total: 24, currency: "eur", ...over,
});

let n = 0;
function deliver(type: string, data: unknown) {
  n += 1;
  const id = `msg_lock_${n}`;
  const ts = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ id, api_version: "v1", type, timestamp: new Date().toISOString(), data });
  const sig = crypto.createHmac("sha256", Buffer.from(V1_HEX, "hex")).update(`${id}.${ts}.${body}`).digest("base64");
  return POST(new NextRequest("https://medpruf.com/api/webhooks/whop", { method: "POST", headers: { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` }, body }));
}

let claims: Map<string, Record<string, unknown>>;
let ledger: Array<Record<string, unknown>>;
let ledgerReadFails: boolean;
const T = Date.now();
const redirect = (tier: string) => ({ event: "checkout_redirected", created_at: new Date(T - 5 * 60_000).toISOString(), tier, checkout_session_id: "ch_1", metadata: {} });
let scoped: Array<Record<string, unknown>>;
let scopedReadFails: boolean;

/** Like PostgREST: only the selected columns come back, so a column missing from a select shows up as undefined. */
function project(rows: Array<Record<string, unknown>>, columns?: string) {
  const want = (columns ?? "").split(",").map((x) => x.trim());
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => want.includes(k))));
}

function handler(c: FakeCall): FakeResult | undefined {
  if (c.table === "processed_webhook_events") {
    const id = (eqVal(c, "event_id") as string | undefined) ?? (c.payload as { event_id?: string } | undefined)?.event_id;
    if (c.op === "insert") {
      const row = c.payload as { event_id: string; payload: Record<string, unknown> };
      if (claims.has(row.event_id)) return { error: { code: "23505", message: "dup" } };
      claims.set(row.event_id, { ...row.payload }); return { data: { event_id: row.event_id } };
    }
    if (c.op === "delete") { if (id) claims.delete(id); return { data: null }; }
    if (c.op === "select") return c.filters.some((f) => f.kind === "like") ? { data: [] } : { data: id && claims.has(id) ? { payload: claims.get(id) } : null };
    if (c.op === "update") {
      const want = c.filters.find((f) => f.kind === "eq" && f.column === "payload->>mail")?.value;
      const cur = id ? claims.get(id) : undefined;
      if (!cur || (want !== undefined && cur.mail !== want)) return { data: [] };
      claims.set(id!, { ...(c.payload as { payload: Record<string, unknown> }).payload }); return { data: [{ event_id: id }] };
    }
  }
  if (c.table === "payment_events" && c.op === "select") {
    // the checkout-scoped read (by ch_ id, any user) is told apart from the user-scoped one by its filter
    if (c.filters.some((f) => f.kind === "eq" && (f.column === "metadata->>checkout_config_id" || f.column === "checkout_session_id"))) {
      if (scopedReadFails) return { error: { message: "timeout" } };
      return { data: project(c.filters.some((f) => f.column === "metadata->>checkout_config_id") ? scoped : [], c.columns) };
    }
    return ledgerReadFails ? { error: { message: "timeout" } } : { data: project(ledger, c.columns) };
  }
  if (c.table === "mail_suppression" && c.op === "select") return { data: [] };
  if (c.table === "subscriptions" && c.op === "select") return eqVal(c, "whop_membership_id") === MEMBERSHIP ? { data: [{ user_id: LEARNER }] } : { data: [] };
  if (c.table === "users" && c.op === "select") return eqVal(c, "id") === LEARNER ? { data: { id: LEARNER, email: "learner@example.com", first_name: "Anna", language_code: "de", tier: "free" } } : { data: null };
  return {};
}

const releases = () => h.logPaymentEvent.mock.calls.map((c) => c[1] as Record<string, unknown>).filter((r) => r.event === "checkout_failed");

beforeEach(() => {
  process.env.WHOP_WEBHOOK_SECRET_V1 = `ws_${V1_HEX}`;
  process.env.WHOP_PLAN_NOTES_TRIAL = "plan_trial";
  process.env.WHOP_PLAN_FLEX_MONTH = "plan_flex";
  process.env.WHOP_PLAN_SITTING_PASS = "plan_sitting";
  delete process.env.DECLINE_HELP_MAIL_ENABLED; delete process.env.DUNNING_FIRST_HOLD_ENABLED;
  claims = new Map(); ledger = [redirect("flex_month")]; ledgerReadFails = false; scoped = []; scopedReadFails = false;
  h.sendZohoEmail.mockReset(); h.logPaymentEvent.mockReset(); h.sendZohoEmail.mockResolvedValue({ ok: true, messageId: "m1" });
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("unexpected network call"); }));
  h.handler = handler as (c: unknown) => unknown;
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.WHOP_WEBHOOK_SECRET_V1; });

describe("first-purchase decline releases the lock", () => {
  it("a declined flex_month first purchase writes one card_declined release for that tier", async () => {
    expect((await deliver("payment.failed", failed())).status).toBe(200);
    const rows = releases();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event: "checkout_failed", userId: LEARNER, tier: "flex_month", reason: "card_declined", planId: "plan_flex", paymentId: "pay_LOCK0001" });
    expect((rows[0].metadata as Record<string, unknown>).source).toBe("webhook_first_purchase_decline");
  });
  it("a one-time plan first payment (billing_reason one_time) releases too", async () => {
    ledger = [redirect("sitting_pass")];
    await deliver("payment.failed", failed({ id: "pay_ONE", billing_reason: "one_time", plan: { id: "plan_sitting" } }));
    expect(releases()).toHaveLength(1);
    expect(releases()[0]).toMatchObject({ tier: "sitting_pass" });
  });
  it("redelivery of the same payment is a duplicate: still one release", async () => {
    await deliver("payment.failed", failed());
    const again = await (await deliver("payment.failed", failed())).json();
    expect(again).toMatchObject({ duplicate: true });
    expect(releases()).toHaveLength(1);
  });
  it("three declines of one checkout write one release row", async () => {
    await deliver("payment.failed", failed({ id: "pay_A" }));
    ledger = [...ledger, { event: "checkout_failed", created_at: new Date(T - 4 * 60_000).toISOString(), tier: "flex_month", reason: "card_declined", metadata: {} }];
    await deliver("payment.failed", failed({ id: "pay_B" }));
    await deliver("payment.failed", failed({ id: "pay_C" }));
    expect(releases()).toHaveLength(1);
  });
  it("trial decline is unchanged: released without any redirect row", async () => {
    ledger = [];
    await deliver("payment.failed", failed({ id: "pay_TRIAL", plan: { id: "plan_trial" } }));
    expect(releases()).toHaveLength(1);
    expect(releases()[0]).toMatchObject({ reason: "card_declined", tier: "notes_pro_trial" });
    expect((releases()[0].metadata as Record<string, unknown>).source).toBeUndefined();
  });
});

describe("no release", () => {
  it("a payment of the checkout that no user-scoped row shows (webhook row with user null) blocks the release", async () => {
    scoped = [{ event: "webhook_received", created_at: new Date(T - 60_000).toISOString(), metadata: { whop_event: "payment.succeeded", checkout_config_id: "ch_1" } }];
    await deliver("payment.failed", failed());
    expect(releases()).toHaveLength(0);
  });
  it("a unix-seconds created_at is read too (before the redirect: no release)", async () => {
    await deliver("payment.failed", failed({ checkout_configuration_id: undefined, created_at: Math.floor((T - 60 * 60_000) / 1000) }));
    expect(releases()).toHaveLength(0);
  });
  it("an unreadable checkout-scoped read releases nothing", async () => {
    scopedReadFails = true;
    expect((await deliver("payment.failed", failed())).status).toBe(200);
    expect(releases()).toHaveLength(0);
  });
  it("a decline that belongs to another checkout never frees the newer lock", async () => {
    await deliver("payment.failed", failed({ checkout_configuration_id: "ch_OLD" }));
    expect(releases()).toHaveLength(0);
  });
  it("without a ch_ id, a payment created before the redirect does not release; one after does", async () => {
    await deliver("payment.failed", failed({ checkout_configuration_id: undefined, created_at: new Date(T - 60 * 60_000).toISOString() }));
    expect(releases()).toHaveLength(0);
    await deliver("payment.failed", failed({ id: "pay_NEW", checkout_configuration_id: undefined, created_at: new Date(T - 60_000).toISOString() }));
    expect(releases()).toHaveLength(1);
  });
  it("the generic mirror row carries the ch_ id for the scoped read", async () => {
    await deliver("payment.failed", failed());
    const mirror = h.logPaymentEvent.mock.calls.map((c) => c[1] as Record<string, unknown>).find((r) => r.event === "webhook_received");
    expect((mirror!.metadata as Record<string, unknown>).checkout_config_id).toBe("ch_1");
  });
  it("a captured payment wins: a payment.succeeded or pending webhook after the redirect blocks it", async () => {
    for (const whop_event of ["payment.succeeded", "payment.pending"]) {
      h.logPaymentEvent.mockReset(); claims.clear();
      ledger = [redirect("flex_month"), { event: "webhook_received", created_at: new Date(T - 2 * 60_000).toISOString(), metadata: { whop_event } }];
      await deliver("payment.failed", failed());
      expect(releases()).toHaveLength(0);
    }
  });
  it("a grant after the redirect blocks it", async () => {
    ledger = [redirect("flex_month"), { event: "grant_succeeded", created_at: new Date(T - 2 * 60_000).toISOString(), tier: "flex_month", metadata: {} }];
    await deliver("payment.failed", failed());
    expect(releases()).toHaveLength(0);
  });
  it("this delivery's own payment.failed mirror row is not a signal", async () => {
    ledger = [redirect("flex_month"), { event: "webhook_received", created_at: new Date(T - 1000).toISOString(), metadata: { whop_event: "payment.failed" } }];
    await deliver("payment.failed", failed());
    expect(releases()).toHaveLength(1);
  });
  it("payment.requires_action never releases", async () => {
    await deliver("payment.requires_action", failed());
    expect(releases()).toHaveLength(0);
  });
  it("a recovery link means the same charge can still resume: no release", async () => {
    await deliver("payment.failed", failed({ recovery_url: "https://whop.com/r/abc" }));
    expect(releases()).toHaveLength(0);
  });
  it("a renewal failure (subscription_cycle) never releases", async () => {
    await deliver("payment.failed", failed({ billing_reason: "subscription_cycle" }));
    expect(releases()).toHaveLength(0);
  });
  it("no redirect of that tier in the last 48 hours: nothing to release", async () => {
    ledger = [redirect("sitting_pass")];
    await deliver("payment.failed", failed());
    expect(releases()).toHaveLength(0);
  });
  it("an unreadable ledger releases nothing (never on a guess) and still acks", async () => {
    ledgerReadFails = true;
    expect((await deliver("payment.failed", failed())).status).toBe(200);
    expect(releases()).toHaveLength(0);
  });
});
