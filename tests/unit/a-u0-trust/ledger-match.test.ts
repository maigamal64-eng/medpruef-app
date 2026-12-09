/**
 * a-u0-trust-1119: the pure ledger rule for first Whop payments, the mode
 * switch, the first-payment test and the alert-once helper.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, eqVal, type FakeCall } from "../helpers/fake-supabase";

vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));

import * as Sentry from "@sentry/nextjs";
import {
  alertLedgerMismatch, checkLedgerMatch, decideLedgerMatch, ledgerMatchMode, paymentStartKind, verifyLedgerProof,
  LEDGER_HOLD_CLAIM_PROVIDER, LEDGER_MISMATCH_EVENT, type LedgerRow,
} from "@/lib/whop-ledger-match";

const USER = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-8888-4777-8666-555555555555";

beforeEach(() => {
  process.env.WHOP_PLAN_FLEX_MONTH = "plan_flex";
  process.env.WHOP_PLAN_GUARANTEE_TICKET = "plan_ticket";
  process.env.WHOP_PLAN_SITTING_PASS = "plan_sitting";
  process.env.WHOP_PLAN_FLEX_TRIAL = "plan_flextrial";
  vi.mocked(Sentry.captureMessage).mockClear();
});
afterEach(() => {
  for (const k of ["WHOP_PLAN_FLEX_MONTH", "WHOP_PLAN_GUARANTEE_TICKET", "WHOP_PLAN_SITTING_PASS", "WHOP_PLAN_FLEX_TRIAL"]) delete process.env[k];
});

const row = (over: Partial<LedgerRow> = {}): LedgerRow => ({ user_id: USER, tier: "flex_month", plan_id: "plan_flex", metadata: {}, ...over });
const pay = (over: Partial<Parameters<typeof decideLedgerMatch>[0]> = {}) => ({
  checkoutConfigId: "ch_ours", planId: "plan_flex", metaUserId: USER, membershipMetaUserId: null, metaTier: "flex_month", ...over,
});

describe("ledgerMatchMode", () => {
  it("defaults to shadow; only off, shadow and enforce are read", () => {
    expect(ledgerMatchMode({})).toBe("shadow");
    expect(ledgerMatchMode({ WHOP_LEDGER_MATCH: "OFF" })).toBe("off");
    expect(ledgerMatchMode({ WHOP_LEDGER_MATCH: " enforce " })).toBe("enforce");
    expect(ledgerMatchMode({ WHOP_LEDGER_MATCH: "true" })).toBe("shadow");
    expect(ledgerMatchMode({ WHOP_LEDGER_MATCH: "" })).toBe("shadow");
  });
});

describe("paymentStartKind", () => {
  it("subscription_create and one_time start a membership, subscription_cycle renews, anything else asks the pin", () => {
    expect(paymentStartKind("subscription_create")).toBe("first");
    expect(paymentStartKind("one_time")).toBe("first");
    expect(paymentStartKind("subscription_cycle")).toBe("renewal");
    expect(paymentStartKind(null)).toBe("unknown");
    expect(paymentStartKind("subscription_update")).toBe("unknown");
  });
});

describe("decideLedgerMatch", () => {
  it("a matching first payment grants the ledger user and tier, with sitting and switch from the row", () => {
    const d = decideLedgerMatch(pay(), [row({ metadata: { sitting_last_day: "2026-12-04", switch_from_membership: "mem_old1" } })]);
    expect(d).toEqual({ ok: true, userId: USER, tier: "flex_month", sittingLastDay: "2026-12-04", switchFrom: "mem_old1" });
  });

  it("a dearer metadata tier on the flex_month plan is a tier mismatch", () => {
    expect(decideLedgerMatch(pay({ metaTier: "guarantee_ticket" }), [row()])).toEqual({ ok: false, reason: "tier_mismatch" });
  });

  it("a ledger row for the dearer tier on a cheaper plan is a plan mismatch (whichever way the metadata points)", () => {
    expect(decideLedgerMatch(pay({ metaTier: "guarantee_ticket" }), [row({ tier: "guarantee_ticket", plan_id: "plan_ticket" })]))
      .toEqual({ ok: false, reason: "plan_mismatch" });
  });

  it("a foreign metadata user, on the payment or on the embedded membership, is a user mismatch", () => {
    expect(decideLedgerMatch(pay({ metaUserId: OTHER }), [row()])).toEqual({ ok: false, reason: "user_mismatch" });
    expect(decideLedgerMatch(pay({ metaUserId: null, membershipMetaUserId: OTHER }), [row()])).toEqual({ ok: false, reason: "user_mismatch" });
  });

  it("no ch_ id, or a ch_ we never opened, is held", () => {
    expect(decideLedgerMatch(pay({ checkoutConfigId: null }), [])).toEqual({ ok: false, reason: "no_checkout_config" });
    expect(decideLedgerMatch(pay({ checkoutConfigId: "ch_foreign" }), [])).toEqual({ ok: false, reason: "no_ledger_row" });
  });

  it("two openers for one ch_, a row with no user, or a ledger tier we do not sell is held", () => {
    expect(decideLedgerMatch(pay(), [row(), row({ user_id: OTHER })])).toEqual({ ok: false, reason: "ledger_ambiguous" });
    expect(decideLedgerMatch(pay(), [row({ user_id: null })])).toEqual({ ok: false, reason: "ledger_ambiguous" });
    expect(decideLedgerMatch(pay({ metaTier: null }), [row({ tier: null })])).toEqual({ ok: false, reason: "ledger_tier_unknown" });
  });

  it("metadata stripped entirely still grants from the ledger (the ledger, never metadata, decides)", () => {
    expect(decideLedgerMatch(pay({ metaUserId: null, metaTier: null }), [row()])).toMatchObject({ ok: true, userId: USER, tier: "flex_month" });
  });

  it("no plan id on the payment: the ledger tier stands", () => {
    expect(decideLedgerMatch(pay({ planId: null }), [row()])).toMatchObject({ ok: true, tier: "flex_month" });
  });

  it("an older plan id the ledger row recorded still matches (a plan id rotated after the checkout)", () => {
    expect(decideLedgerMatch(pay({ planId: "plan_retired" }), [row({ plan_id: "plan_retired" })])).toMatchObject({ ok: true });
    expect(decideLedgerMatch(pay({ planId: "plan_retired" }), [row()])).toEqual({ ok: false, reason: "plan_mismatch" });
  });

  it("a switch value that is not a membership id is dropped", () => {
    expect(decideLedgerMatch(pay(), [row({ metadata: { switch_from_membership: "mber_x" } })])).toMatchObject({ ok: true, switchFrom: null });
  });
});

describe("checkLedgerMatch", () => {
  const noMembership = vi.fn(async () => ({ ok: false, status: 403, metaUserId: null, manageUrl: null, checkoutConfigId: null }));
  const run = (handler: (c: FakeCall) => { data?: unknown; error?: { message: string } | null } | undefined, over: Record<string, unknown> = {}, fetchMembership = noMembership) => {
    const { sb, calls } = createFakeSupabase(handler);
    return checkLedgerMatch(sb as never, {
      mode: "enforce", billingReason: "subscription_create", membershipId: "mem_new",
      checkoutConfigId: "ch_ours", planId: "plan_flex", metaUserId: USER, membershipMetaUserId: null, metaTier: "flex_month", ...over,
    } as Parameters<typeof checkLedgerMatch>[1], { fetchMembership }).then((r) => ({ r, calls }));
  };
  const ledger = (c: FakeCall) => c.table === "payment_events" && eqVal(c, "event") === "checkout_session_created" && eqVal(c, "checkout_session_id") === "ch_ours";

  it("off reads nothing", async () => {
    const { r, calls } = await run(() => ({ data: [] }), { mode: "off" });
    expect(r).toEqual({ kind: "not_applicable" });
    expect(calls).toEqual([]);
  });

  it("a subscription_cycle renewal of a pinned membership reads only the pin", async () => {
    const { r, calls } = await run((c) => (c.table === "subscriptions" ? { data: [{ id: "s1" }] } : { data: [] }), { billingReason: "subscription_cycle", metaUserId: null, metaTier: null });
    expect(r).toEqual({ kind: "not_applicable" });
    expect(calls.map((c) => c.table)).toEqual(["subscriptions"]);
  });

  it("a renewal of a membership with no pin (its first payment was held) is checked: forged metadata stays held, the opener is granted", async () => {
    const handler = (c: FakeCall) => (c.table === "subscriptions" ? { data: [] } : ledger(c) ? { data: [row()] } : c.table === "users" ? { data: { id: USER } } : { data: [] });
    expect((await run(handler, { billingReason: "subscription_cycle", metaUserId: null, membershipMetaUserId: OTHER, metaTier: null })).r).toEqual({ kind: "mismatch", reason: "user_mismatch" });
    expect((await run(handler, { billingReason: "subscription_cycle", metaUserId: null, metaTier: null })).r).toMatchObject({ kind: "match", userId: USER, tier: "flex_month" });
  });

  it("a first payment is checked even when its membership is pinned (no pin read)", async () => {
    const { r, calls } = await run((c) => (ledger(c) ? { data: [row()] } : c.table === "users" ? { data: { id: USER } } : { data: [{ id: "s1" }] }));
    expect(r).toMatchObject({ kind: "match" });
    expect(calls.some((c) => c.table === "subscriptions")).toBe(false);
  });

  it("no ch_ id on the payload: the Whop membership read supplies it; a transient read is unavailable; a refusal leaves none", async () => {
    const handler = (c: FakeCall) => (ledger(c) ? { data: [row()] } : c.table === "users" ? { data: { id: USER } } : { data: [] });
    const withCh = vi.fn(async () => ({ ok: true, status: 200, metaUserId: null, manageUrl: null, checkoutConfigId: "ch_ours" }));
    expect((await run(handler, { checkoutConfigId: null }, withCh)).r).toMatchObject({ kind: "match", userId: USER });
    expect(withCh).toHaveBeenCalledWith("mem_new");
    const down = vi.fn(async () => ({ ok: false, status: 502, metaUserId: null, manageUrl: null, checkoutConfigId: null }));
    expect((await run(handler, { checkoutConfigId: null }, down)).r).toEqual({ kind: "unavailable", step: "membership" });
    expect((await run(handler, { checkoutConfigId: null })).r).toEqual({ kind: "mismatch", reason: "no_checkout_config" });
  });

  it("an unknown billing reason on a pinned membership is a renewal (not checked)", async () => {
    const { r } = await run((c) => (c.table === "subscriptions" ? { data: [{ id: "s1" }] } : { data: [] }), { billingReason: null });
    expect(r).toEqual({ kind: "not_applicable" });
  });

  it("an unknown billing reason with no pin is checked like a first payment", async () => {
    const { r } = await run((c) => (c.table === "subscriptions" ? { data: [] } : ledger(c) ? { data: [row()] } : c.table === "users" ? { data: { id: USER } } : { data: [] }), { billingReason: null });
    expect(r).toMatchObject({ kind: "match", userId: USER, tier: "flex_month" });
  });

  it("a match needs the opener account to exist", async () => {
    const { r } = await run((c) => (ledger(c) ? { data: [row()] } : c.table === "users" ? { data: null } : { data: [] }));
    expect(r).toEqual({ kind: "mismatch", reason: "ledger_user_missing" });
  });

  it("a failed ledger, pin or user read is unavailable, never a verdict", async () => {
    expect((await run((c) => (c.table === "payment_events" ? { error: { message: "boom" } } : { data: [] }))).r).toEqual({ kind: "unavailable", step: "ledger" });
    expect((await run((c) => (c.table === "subscriptions" ? { error: { message: "boom" } } : { data: [] }), { billingReason: null })).r).toEqual({ kind: "unavailable", step: "pin" });
    expect((await run((c) => (ledger(c) ? { data: [row()] } : c.table === "users" ? { error: { message: "boom" } } : { data: [] }))).r).toEqual({ kind: "unavailable", step: "user" });
  });
});

describe("alertLedgerMismatch", () => {
  function world(rowError = false) {
    const claims = new Set<string>();
    const { sb, calls } = createFakeSupabase((c) => {
      if (c.table === "processed_webhook_events" && c.op === "insert") {
        const p = c.payload as { provider: string; event_id: string };
        const key = `${p.provider}:${p.event_id}`;
        if (claims.has(key)) return { error: { code: "23505", message: "duplicate" } };
        claims.add(key);
        return { data: { event_id: p.event_id } };
      }
      if (c.table === "processed_webhook_events" && c.op === "delete") {
        claims.delete(`${eqVal(c, "provider")}:${eqVal(c, "event_id")}`);
        return {};
      }
      if (c.table === "user_events" && c.op === "insert") return rowError ? { error: { message: "insert failed" } } : {};
      return {};
    });
    return { sb, calls, claims };
  }
  const input = { paymentId: "pay_x1", checkoutConfigId: "ch_x", planId: "plan_flex", reason: "tier_mismatch" as const, held: true };

  it("alerts once per payment: claim, one ids-only row, Sentry", async () => {
    const w = world();
    expect(await alertLedgerMismatch(w.sb as never, input)).toEqual({ alerted: true });
    expect(await alertLedgerMismatch(w.sb as never, input)).toEqual({ alerted: false });
    const rows = w.calls.filter((c) => c.table === "user_events" && c.op === "insert");
    expect(rows).toHaveLength(1);
    expect(rows[0].payload).toEqual({
      user_id: "whop-webhook", event_type: LEDGER_MISMATCH_EVENT,
      event_data: { payment_id: "pay_x1", checkout_config_id: "ch_x", plan_id: "plan_flex", reason: "tier_mismatch", mode: "enforce", held: true },
    });
    expect([...w.claims]).toEqual([`${LEDGER_HOLD_CLAIM_PROVIDER}:pay_x1`]);
    expect(vi.mocked(Sentry.captureMessage)).toHaveBeenCalledTimes(1);
  });

  it("a failed row frees the claim so the next sighting alerts again", async () => {
    const w = world(true);
    expect(await alertLedgerMismatch(w.sb as never, { ...input, held: false })).toEqual({ alerted: false });
    expect(w.claims.size).toBe(0);
  });
});

describe("verifyLedgerProof (checkout verify under enforce)", () => {
  const sbWith = (rows: unknown, error: { message: string } | null = null) =>
    createFakeSupabase((c) => (c.table === "payment_events" && eqVal(c, "checkout_session_id") === "ch_ours" ? (error ? { error } : { data: rows }) : { data: [] })).sb as never;
  it("ok only for the single opener of the ch_ and the tier being verified", async () => {
    expect(await verifyLedgerProof(sbWith([row()]), { userId: USER, tier: "flex_month", checkoutConfigId: "ch_ours" })).toBe("ok");
    expect(await verifyLedgerProof(sbWith([row()]), { userId: OTHER, tier: "flex_month", checkoutConfigId: "ch_ours" })).toBe("refused");
    expect(await verifyLedgerProof(sbWith([row()]), { userId: USER, tier: "guarantee_ticket", checkoutConfigId: "ch_ours" })).toBe("refused");
    expect(await verifyLedgerProof(sbWith([]), { userId: USER, tier: "flex_month", checkoutConfigId: "ch_ours" })).toBe("refused");
    expect(await verifyLedgerProof(sbWith([row()]), { userId: USER, tier: "flex_month", checkoutConfigId: null })).toBe("refused");
    expect(await verifyLedgerProof(sbWith(null, { message: "timeout" }), { userId: USER, tier: "flex_month", checkoutConfigId: "ch_ours" })).toBe("unavailable");
  });
});
