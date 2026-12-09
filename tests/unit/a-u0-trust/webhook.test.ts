/**
 * a-u0-trust-1119, spec test 3 (U0): the Pro webhook grants a FIRST payment
 * only when it matches our own checkout_session_created row for its ch_ id,
 * and grants from that row (user, tier, sitting, switch), never from
 * metadata. A renewal keeps resolving by its membership pin. off, shadow and
 * enforce each behave as documented in src/lib/whop-ledger-match.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { whopSignedHeaders, useWhopV1Secret } from "../helpers/whop-signed";
import { createFakeSupabase, eqVal, type FakeCall, type FakeResult } from "../helpers/fake-supabase";

vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/webhook-logger", () => ({ logWebhookAttempt: vi.fn() }));
vi.mock("@/lib/reddit-capi", () => ({ sendRedditConversion: vi.fn() }));
vi.mock("@/lib/email/zoho", () => ({ sendZohoEmail: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/after-response", () => ({ afterResponse: vi.fn(async () => undefined) }));
vi.mock("@/lib/referral-exam-reward", () => ({ qualifyReferralOnActivity: vi.fn(), isReferralExamRewardEnabled: () => false }));
vi.mock("@/lib/whop-switch", () => ({ stopSwitchedRenewal: vi.fn(async () => "not_switch") }));

const USER = "573a6d8c-7871-4c77-8b88-d0748b7f4785";
const OTHER = "3fc19458-0000-4000-8000-00000000abcd";

const store = vi.hoisted(() => ({
  calls: [] as unknown[],
  claims: new Set<string>(),
  payloads: new Map<string, unknown>(),
  ledger: new Map<string, Array<Record<string, unknown>>>(),
  pins: new Map<string, string>(),
  ledgerError: false,
  granted: new Set<string>(),
}));
// The funnel logger records grant_succeeded so a redelivery reads the payment as settled.
vi.mock("@/lib/paymentEvents", () => ({
  logPaymentEvent: vi.fn(async (_sb: unknown, e: { event: string; paymentId?: string | null }) => {
    if (e.event === "grant_succeeded" && e.paymentId) store.granted.add(e.paymentId);
    return true;
  }),
}));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () => createFakeSupabase((c: FakeCall): FakeResult | undefined => {
    store.calls.push(c);
    if (c.table === "processed_webhook_events" && c.op === "insert") {
      const p = c.payload as { provider: string; event_id: string };
      const key = `${p.provider}:${p.event_id}`;
      if (store.claims.has(key)) return { error: { code: "23505", message: "duplicate key" } };
      store.claims.add(key);
      store.payloads.set(key, (c.payload as { payload?: unknown }).payload ?? {});
      return { data: { event_id: p.event_id } };
    }
    if (c.table === "processed_webhook_events" && c.op === "update") {
      const key = `${eqVal(c, "provider")}:${eqVal(c, "event_id")}`;
      if (store.claims.has(key)) store.payloads.set(key, (c.payload as { payload?: unknown }).payload ?? {});
      return { data: [] };
    }
    if (c.table === "processed_webhook_events" && c.op === "delete") {
      store.claims.delete(`${eqVal(c, "provider") ?? "whop"}:${eqVal(c, "event_id")}`);
      return {};
    }
    if (c.table === "processed_webhook_events" && c.op === "select") {
      const key = `${eqVal(c, "provider") ?? "whop"}:${eqVal(c, "event_id")}`;
      return store.claims.has(key) ? { data: { payload: store.payloads.get(key), processed_at: new Date().toISOString() } } : { data: null };
    }
    if (c.table === "users" && c.op === "select") {
      const id = eqVal(c, "id") as string | undefined;
      return id === USER || id === OTHER ? { data: { id, tier: "free", tier_expires_at: null, role: "user", email: "learner@example.test" } } : { data: null };
    }
    if (c.table === "subscriptions" && c.op === "select") {
      // The resolver's and the ledger rule's pin reads.
      const pinned = store.pins.get(String(eqVal(c, "whop_membership_id") ?? ""));
      if (pinned && (c.columns === "user_id, updated_at")) return { data: [{ user_id: pinned, updated_at: new Date().toISOString() }] };
      if (pinned && c.columns === "id") return { data: [{ id: "sub_pinned" }] };
      return { data: [] };
    }
    if (c.table === "subscriptions" && c.op === "insert") return { data: { id: "sub_new" } };
    if (c.table === "payment_events" && c.op === "select") {
      if (eqVal(c, "event") === "checkout_session_created") {
        if (store.ledgerError) return { error: { message: "statement timeout" } };
        return { data: store.ledger.get(String(eqVal(c, "checkout_session_id"))) ?? [] };
      }
      if (eqVal(c, "event") === "grant_succeeded") return { data: store.granted.has(String(eqVal(c, "payment_id"))) ? [{ id: 1 }] : [] };
      return { data: [] };
    }
    if (c.table === "user_events" && c.op === "select") return { data: [] };
    return {};
  }).sb,
}));

import { POST } from "@/app/api/webhooks/whop/route";
import { logPaymentEvent } from "@/lib/paymentEvents";
import { stopSwitchedRenewal } from "@/lib/whop-switch";

const calls = () => store.calls as FakeCall[];
const grantWrites = () => calls().filter((c) => (c.table === "subscriptions" && c.op !== "select") || (c.table === "users" && c.op === "update") || c.table.startsWith("rpc:grant"));
const subInserts = () => calls().filter((c) => c.table === "subscriptions" && c.op === "insert").map((c) => c.payload as Record<string, unknown>);
const ledgerAlerts = () => calls().filter((c) => c.table === "user_events" && c.op === "insert" && (c.payload as { event_type: string }).event_type === "whop_ledger_mismatch")
  .map((c) => (c.payload as { event_data: Record<string, unknown> }).event_data);
const ledgerReads = () => calls().filter((c) => c.table === "payment_events" && c.op === "select" && eqVal(c, "event") === "checkout_session_created");
const funnel = (event: string) => vi.mocked(logPaymentEvent).mock.calls.map((c) => c[1]).filter((e) => e.event === event);

function deliver(data: Record<string, unknown>) {
  const body = JSON.stringify({ action: "payment.succeeded", data });
  return POST(new NextRequest("https://medpruf.com/api/webhooks/whop", { method: "POST", headers: whopSignedHeaders(body), body }));
}
/** A first flex_month payment as Whop sends it, opened through our ch_ch_flex1. */
const first = (id: string, over: Record<string, unknown> = {}) => ({
  id, billing_reason: "subscription_create", checkout_configuration_id: "ch_flex1",
  plan: { id: "plan_flex" }, membership: { id: `mem_${id}` },
  metadata: { medpruef_user_id: USER, tier: "flex_month" },
  final_amount: 24, amount_after_fees: 22.1, currency: "eur", ...over,
});
const ledgerRow = (over: Record<string, unknown> = {}) => ({ user_id: USER, tier: "flex_month", plan_id: "plan_flex", metadata: {}, ...over });

beforeEach(() => {
  useWhopV1Secret();
  process.env.WHOP_PLAN_FLEX_MONTH = "plan_flex";
  process.env.WHOP_PLAN_GUARANTEE_TICKET = "plan_ticket";
  process.env.WHOP_PLAN_FLEX_TRIAL = "plan_flextrial";
  store.calls = [];
  store.claims = new Set();
  store.payloads = new Map();
  store.ledger = new Map([["ch_flex1", [ledgerRow()]]]);
  store.pins = new Map();
  store.ledgerError = false;
  store.granted = new Set();
  vi.mocked(logPaymentEvent).mockClear();
  vi.mocked(stopSwitchedRenewal).mockClear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 403 })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const k of ["WHOP_LEDGER_MATCH", "WHOP_PLAN_FLEX_MONTH", "WHOP_PLAN_GUARANTEE_TICKET", "WHOP_PLAN_FLEX_TRIAL"]) delete process.env[k];
});

describe("enforce: a first payment grants only from our checkout ledger", () => {
  beforeEach(() => { process.env.WHOP_LEDGER_MATCH = "enforce"; });

  const held: Array<[string, Record<string, unknown>, string]> = [
    ["metadata names the dearer guarantee_ticket on the flex_month plan", first("pay_dear", { metadata: { medpruef_user_id: USER, tier: "guarantee_ticket" } }), "tier_mismatch"],
    ["metadata names another account than the ch_ opener", first("pay_foreign", { metadata: { medpruef_user_id: OTHER, tier: "flex_month" } }), "user_mismatch"],
    ["the ch_ id is not one we opened", first("pay_unknownch", { checkout_configuration_id: "ch_not_ours" }), "no_ledger_row"],
    ["the payment names no ch_ id", first("pay_noch", { checkout_configuration_id: undefined }), "no_checkout_config"],
  ];
  for (const [label, data, reason] of held) {
    it(`${label}: held, nothing granted, one alert, a redelivery stays a duplicate`, async () => {
      const res = await deliver(data);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ activated: false, reason: "ledger_mismatch" });
      expect(grantWrites()).toEqual([]);
      expect(ledgerAlerts()).toEqual([{ payment_id: data.id, checkout_config_id: data.checkout_configuration_id ?? null, plan_id: "plan_flex", reason, mode: "enforce", held: true }]);
      expect(funnel("grant_failed")).toHaveLength(1);
      expect(funnel("grant_failed")[0]).toMatchObject({ reason: "ledger_mismatch", paymentId: data.id, metadata: { cause: reason } });
      // The kept claim carries its outcome, so a redelivery is settled.
      expect(store.payloads.get(`whop:${data.id}`)).toMatchObject({ outcome: "ledger_mismatch" });
      const again = await deliver(data);
      expect(await again.json()).toMatchObject({ duplicate: true });
      expect(grantWrites()).toEqual([]);
      expect(ledgerAlerts()).toHaveLength(1);
      expect(calls().some((c) => c.table === "processed_webhook_events" && c.op === "delete" && eqVal(c, "provider") === "whop")).toBe(false);
    });
  }

  it("a matching first payment grants once, to the ledger opener", async () => {
    const res = await deliver(first("pay_ok"));
    expect(await res.json()).toMatchObject({ activated: true, tier: "flex_month" });
    expect(subInserts()).toHaveLength(1);
    expect(subInserts()[0]).toMatchObject({ user_id: USER, tier: "flex_month", provider_payment_id: "pay_ok" });
    expect(ledgerAlerts()).toEqual([]);
    const again = await deliver(first("pay_ok"));
    expect(await again.json()).toMatchObject({ duplicate: true });
    expect(subInserts()).toHaveLength(1);
  });

  it("metadata stripped from the payment still grants the ledger opener and tier", async () => {
    const res = await deliver(first("pay_bare", { metadata: null }));
    expect(await res.json()).toMatchObject({ activated: true, tier: "flex_month" });
    expect(subInserts()[0]).toMatchObject({ user_id: USER, tier: "flex_month" });
  });

  it("a subscription_cycle renewal with null metadata grants through its pin, with no ledger read and no alert", async () => {
    store.pins.set("mem_live", USER);
    const res = await deliver({
      id: "pay_cycle", billing_reason: "subscription_cycle", checkout_configuration_id: "ch_flex1",
      plan: { id: "plan_flex" }, membership: { id: "mem_live" }, metadata: null,
      final_amount: 24, amount_after_fees: 22.1, currency: "eur",
    });
    expect(await res.json()).toMatchObject({ activated: true, tier: "flex_month" });
    expect(ledgerReads()).toEqual([]);
    expect(ledgerAlerts()).toEqual([]);
  });

  it("a held first payment, then a renewal on the same membership with forged membership metadata: still held, nothing granted", async () => {
    const forged = { medpruef_user_id: OTHER, tier: "guarantee_ticket" };
    await deliver(first("pay_h1", { membership: { id: "mem_forged", metadata: forged }, metadata: forged }));
    const res = await deliver({
      id: "pay_h1_cycle", billing_reason: "subscription_cycle", checkout_configuration_id: "ch_flex1",
      plan: { id: "plan_flex" }, membership: { id: "mem_forged", metadata: forged }, metadata: null,
      final_amount: 24, amount_after_fees: 22.1, currency: "eur",
    });
    expect(await res.json()).toMatchObject({ activated: false, reason: "ledger_mismatch" });
    expect(grantWrites()).toEqual([]);
    expect(ledgerAlerts().map((a) => a.reason)).toEqual(["user_mismatch", "user_mismatch"]);
  });

  it("a payload with no ch_ id takes it from the Whop membership read and grants the opener", async () => {
    vi.stubEnv("WHOP_API_KEY", "k_synthetic");
    vi.stubGlobal("fetch", vi.fn(async (input: string) => (String(input).includes("/memberships/")
      ? new Response(JSON.stringify({ id: "mem_noch2", checkout_configuration_id: "ch_flex1", metadata: {} }), { status: 200 })
      : new Response("{}", { status: 403 }))));
    const res = await deliver(first("pay_noch2", { checkout_configuration_id: undefined, membership: { id: "mem_noch2" } }));
    expect(await res.json()).toMatchObject({ activated: true, tier: "flex_month" });
    expect(subInserts()[0]).toMatchObject({ user_id: USER });
  });

  it("no billing reason on an unpinned membership is checked like a first payment", async () => {
    const res = await deliver(first("pay_noreason", { billing_reason: undefined, metadata: { medpruef_user_id: OTHER, tier: "flex_month" } }));
    expect(await res.json()).toMatchObject({ activated: false, reason: "ledger_mismatch" });
    expect(ledgerAlerts()[0]).toMatchObject({ reason: "user_mismatch" });
  });

  it("a pinned renewal takes its tier from the plan, not from metadata", async () => {
    store.pins.set("mem_pinned2", USER);
    const res = await deliver({
      id: "pay_pinned_meta", billing_reason: "subscription_cycle", checkout_configuration_id: "ch_flex1",
      plan: { id: "plan_flex" }, membership: { id: "mem_pinned2" }, metadata: { medpruef_user_id: USER, tier: "guarantee_ticket" },
      final_amount: 24, amount_after_fees: 22.1, currency: "eur",
    });
    expect(await res.json()).toMatchObject({ activated: true, tier: "flex_month" });
  });

  it("a switch stops only the membership named in the ledger row, never the one in metadata", async () => {
    store.ledger.set("ch_flex1", [ledgerRow({ metadata: { switch_from_membership: "mem_ownold" } })]);
    const res = await deliver(first("pay_switch", { metadata: { medpruef_user_id: USER, tier: "flex_month", switch_from_membership: "mem_victim" } }));
    expect(await res.json()).toMatchObject({ activated: true });
    const args = vi.mocked(stopSwitchedRenewal).mock.calls.map((c) => c[1] as { metaSwitchFrom: string | null });
    expect(args).toHaveLength(1);
    expect(args[0].metaSwitchFrom).toBe("mem_ownold");
  });

  it("a redelivery of a granted payment never passes the metadata switch target", async () => {
    await deliver(first("pay_sw2", { metadata: { medpruef_user_id: USER, tier: "flex_month", switch_from_membership: "mem_victim" } }));
    vi.mocked(stopSwitchedRenewal).mockClear();
    await deliver(first("pay_sw2", { metadata: { medpruef_user_id: USER, tier: "flex_month", switch_from_membership: "mem_victim" } }));
    const args = vi.mocked(stopSwitchedRenewal).mock.calls.map((c) => c[1] as { metaSwitchFrom: string | null });
    expect(args).toHaveLength(1);
    expect(args[0].metaSwitchFrom).toBeNull();
  });

  it("the EUR 0 card-trial start follows the same rule: its trial checkout row grants the trial window", async () => {
    store.ledger.set("ch_trial1", [ledgerRow({ tier: "flex_month_trial", plan_id: "plan_flextrial" })]);
    const res = await deliver(first("pay_trial0", { checkout_configuration_id: "ch_trial1", plan: { id: "plan_flextrial" }, metadata: { medpruef_user_id: USER, tier: "flex_month_trial" }, final_amount: 0, amount_after_fees: 0 }));
    expect(await res.json()).toMatchObject({ activated: true, tier: "flex_month_trial" });
    expect(subInserts()[0]).toMatchObject({ tier: "flex_month_trial", user_id: USER });
  });

  it("a failed ledger read answers 503 and frees the claim so Whop retries", async () => {
    store.ledgerError = true;
    const res = await deliver(first("pay_dbblip"));
    expect(res.status).toBe(503);
    expect(grantWrites()).toEqual([]);
    expect(store.claims.has("whop:pay_dbblip")).toBe(false);
    store.ledgerError = false;
    const retry = await deliver(first("pay_dbblip"));
    expect(await retry.json()).toMatchObject({ activated: true });
  });
});

describe("shadow (default): decide and alert, grant exactly as today", () => {
  it("a dearer metadata tier still grants the metadata tier (today) and alerts once, not held", async () => {
    const res = await deliver(first("pay_shadow", { plan: { id: "plan_flex" }, metadata: { medpruef_user_id: USER, tier: "guarantee_ticket" }, final_amount: 300, amount_after_fees: 280 }));
    expect(await res.json()).toMatchObject({ activated: true, tier: "guarantee_ticket" });
    expect(ledgerAlerts()).toEqual([expect.objectContaining({ payment_id: "pay_shadow", reason: "tier_mismatch", mode: "shadow", held: false })]);
    await deliver(first("pay_shadow", { metadata: { medpruef_user_id: USER, tier: "guarantee_ticket" } }));
    expect(ledgerAlerts()).toHaveLength(1);
  });

  it("a matching payment grants with no alert", async () => {
    const res = await deliver(first("pay_shadow_ok"));
    expect(await res.json()).toMatchObject({ activated: true });
    expect(ledgerAlerts()).toEqual([]);
  });

  it("a failed ledger read grants as today (no 503)", async () => {
    store.ledgerError = true;
    const res = await deliver(first("pay_shadow_blip"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ activated: true });
  });

  it("the switch target stays today's metadata value", async () => {
    store.ledger.set("ch_flex1", [ledgerRow({ metadata: { switch_from_membership: "mem_ownold" } })]);
    await deliver(first("pay_shadow_sw", { metadata: { medpruef_user_id: USER, tier: "flex_month", switch_from_membership: "mem_ownold" } }));
    expect((vi.mocked(stopSwitchedRenewal).mock.calls[0][1] as { metaSwitchFrom: string | null }).metaSwitchFrom).toBe("mem_ownold");
  });
});

describe("off: today's path, no ledger read at all", () => {
  it("a mismatching payment grants the metadata tier with no read and no alert", async () => {
    process.env.WHOP_LEDGER_MATCH = "off";
    const res = await deliver(first("pay_off", { checkout_configuration_id: "ch_not_ours" }));
    expect(await res.json()).toMatchObject({ activated: true, tier: "flex_month" });
    expect(ledgerReads().filter((c) => c.columns === "user_id, tier, plan_id, metadata")).toEqual([]);
    expect(ledgerAlerts()).toEqual([]);
    expect(calls().some((c) => c.table === "processed_webhook_events" && c.op === "insert" && (c.payload as { provider: string }).provider === "whop_ledger_hold")).toBe(false);
  });
});
