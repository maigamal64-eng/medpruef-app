/**
 * a-chat-credits: who counts as paying (rule 2), the RPC meter of one message, and the lines a paying
 * learner reads while the switch is on. Pure and in memory.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { RpcClient } from "@/lib/ai/limits";
import { conservativeMessageFloor, messageCostText, offerView, usageView } from "@/components/mentor/view-model";
import { mentorT, type MentorUiLang } from "@/lib/i18n-mentor";
import type { CreditPackageRow, MentorPackageId, MentorPackageOffer, MentorUsageResponse } from "@/lib/mentor/contract";
import { MENTOR_MESSAGE_CAP_MICRO, messageBarMicro, messagesLeft } from "@/lib/mentor/config";
import { buildOffers } from "@/lib/mentor/credits/packages";
import { interpretSettleMessage } from "@/lib/mentor/ledger";
import { createMessageMeter } from "@/lib/mentor/meter";
import { readTrialOnlyAccess, trialOnlyAccess } from "@/lib/mentor/paid-model";
import { InMemoryLedger } from "@/lib/mentor/test-meter";
import { REQ_A, USER, usage } from "./setup";

const NOW = new Date("2026-12-30T04:00:00Z");
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();
type Row = Parameters<typeof trialOnlyAccess>[0][number];
const row = (over: Partial<Row>): Row => ({ id: "s1", user_id: USER, tier: "flex_month", status: "active", payment_provider: "whop", amount_cents: 2400, provider_payment_id: "pay_1", granted_payment_ids: null, started_at: days(-1), expires_at: days(2), ...over });

describe("rule 2: a trial is not paying", () => {
  const reverse = row({ tier: "reverse_trial", payment_provider: "trial", amount_cents: 0 });
  const card = row({ tier: "flex_month_trial", amount_cents: 0 });
  const seat = row({ tier: "seed_seat", payment_provider: "seat", amount_cents: 0 });
  const legacy = row({ tier: "notes_free_trial", payment_provider: "trial", amount_cents: null });

  it("the trial without a card, the card trial, the old trials and a seat keep today's model", () => {
    for (const r of [reverse, card, seat, legacy, row({ tier: "notes_pro_trial", amount_cents: null })]) expect(trialOnlyAccess([r], days(2), NOW), String(r.tier)).toBe(true);
    expect(trialOnlyAccess([reverse, seat], days(2), NOW)).toBe(true);
  });

  it("a payment ends the trial: the converted card trial, a plan bought during it, a paid row beside a seat", () => {
    expect(trialOnlyAccess([row({ tier: "flex_month_trial", amount_cents: 2400, expires_at: days(30) })], days(30), NOW)).toBe(false);
    expect(trialOnlyAccess([{ ...card, granted_payment_ids: [{ payment_id: "pay_2", amount_cents: 2400 }] }], days(2), NOW)).toBe(false);
    expect(trialOnlyAccess([reverse, row({ expires_at: days(30) })], days(30), NOW)).toBe(false);
    expect(trialOnlyAccess([seat, row({ tier: "half_year" })], days(2), NOW)).toBe(false);
  });

  it("Pro given by hand, a reward and the zero amount bridge row of a payer are paid access, not a trial", () => {
    expect(trialOnlyAccess([], days(40), NOW)).toBe(false);
    expect(trialOnlyAccess([], null, NOW)).toBe(false);
    expect(trialOnlyAccess([row({ tier: "half_year", payment_provider: "manual", amount_cents: 0 })], days(2), NOW)).toBe(false);
    // Pro that runs past the trial, or without an end, is Pro on top of it.
    expect(trialOnlyAccess([reverse], days(30), NOW)).toBe(false);
    expect(trialOnlyAccess([reverse], null, NOW)).toBe(false);
  });

  it("an ended trial row says nothing about today's access", () => {
    expect(trialOnlyAccess([{ ...reverse, expires_at: days(-1) }], days(30), NOW)).toBe(false);
    expect(trialOnlyAccess([{ ...reverse, status: "expired" }], days(30), NOW)).toBe(false);
  });

  it("the team is asked nothing; a read error is thrown, never read as paying", async () => {
    let reads = 0;
    const db = (result: { data: unknown; error: unknown }) => ({ from: () => { reads++; const q = { select: () => q, eq: () => q, limit: async () => result }; return q; } }) as never;
    expect(await readTrialOnlyAccess(db({ data: null, error: null }), { userId: USER, role: "admin", tier: "free", tierExpiresAt: null }, NOW)).toBe(false);
    expect(reads).toBe(0);
    const pro = { userId: USER, role: "user", tier: "pro", tierExpiresAt: days(2) };
    expect(await readTrialOnlyAccess(db({ data: [reverse], error: null }), pro, NOW)).toBe(true);
    await expect(readTrialOnlyAccess(db({ data: null, error: { code: "57014" } }), pro, NOW)).rejects.toThrow("57014");
  });
});

describe("the message meter over the RPCs", () => {
  function client(reply: (fn: string) => unknown) {
    const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const c: RpcClient = { async rpc(fn, args = {}) { calls.push({ fn, args }); const r = reply(fn); return r instanceof Error ? { data: null, error: { message: r.message } } : { data: r, error: null }; } };
    return { c, calls };
  }
  const u = { ...usage(100, 10), model: "claude-sonnet-5-6" };

  it("holds the cap with call 0, records later calls, books all calls at once", async () => {
    const { c, calls } = client((fn) => (fn === "mentor_settle_message" ? { ok: true, user_micro: 25_000, house_micro: 5, overrun: false } : { ok: true, remaining_micro: 0 }));
    const m = createMessageMeter(c, USER, MENTOR_MESSAGE_CAP_MICRO);
    expect(await m.reserve(REQ_A, 0, 141_280)).toEqual({ ok: true, remainingMicro: 0 });
    await m.reserve(REQ_A, 1, 150_000);
    expect(await m.settleMessage!(REQ_A, [{ callIndex: 0, actualMicro: 25_005, usage: u, billUser: true }])).toEqual({ ok: true, userMicro: 25_000, houseMicro: 5, overrun: false });
    expect(calls.map((x) => [x.fn, x.args.p_call_index, x.args.p_ceiling_micro, x.args.p_cap_micro])).toEqual([["mentor_reserve_message", 0, 141_280, 25_000], ["mentor_reserve_message", 1, 150_000, 25_000], ["mentor_settle_message", undefined, undefined, undefined]]);
    expect(calls[2].args.p_calls).toEqual([{ call_index: 0, actual_micro: 25_005, bill_user: true, usage: { model: "claude-sonnet-5-6", input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }]);
  });

  it("releases and records input evidence only for call 0, and never books one call alone", async () => {
    const { c, calls } = client(() => ({ ok: true }));
    const m = createMessageMeter(c, USER, 25_000);
    expect(await m.release(REQ_A, 1)).toEqual({ ok: true });
    expect(await m.settleInput(REQ_A, 2, 10)).toEqual({ ok: false });
    expect(await m.settle(REQ_A, 0, 10, u, true)).toMatchObject({ ok: false, reason: "invalid_args" });
    expect(calls).toEqual([]);
    await m.release(REQ_A, 0);
    await m.settleInput(REQ_A, 0, 10);
    expect(calls.map((x) => x.fn)).toEqual(["mentor_release", "mentor_settle_input"]);
  });

  it("fails closed: missing changeset, odd replies and bad input make no call possible", async () => {
    const missing = createMessageMeter(client(() => new Error("Could not find the function public.mentor_reserve_message")).c, USER, 25_000);
    expect(await missing.reserve(REQ_A, 0, 10)).toMatchObject({ ok: false, reason: "db_error" });
    const { c, calls } = client(() => ({ ok: true }));
    const m = createMessageMeter(c, USER, 25_000);
    for (const bad of [[], [{ callIndex: 0, actualMicro: 1.5, usage: u, billUser: true }], [{ callIndex: 16, actualMicro: 1, usage: u, billUser: true }]]) expect(await m.settleMessage!(REQ_A, bad)).toMatchObject({ ok: false, reason: "invalid_args" });
    expect(await m.reserve(REQ_A, 0, 0)).toMatchObject({ ok: false, reason: "invalid_args" });
    expect(calls).toEqual([]);
    expect(() => createMessageMeter(c, USER, 0)).toThrow(RangeError);
    for (const reply of [null, "x", {}, { ok: true }, { ok: true, user_micro: -1, house_micro: 0 }, { ok: false, reason: "weird" }]) expect(interpretSettleMessage(reply, null)).toMatchObject({ ok: false, reason: "bad_response" });
    expect(interpretSettleMessage({ ok: true, duplicate: true, user_micro: "7", house_micro: 0 }, null)).toEqual({ ok: true, duplicate: true, userMicro: 7, houseMicro: 0, overrun: false });
  });
});

describe("one function for the bar and the count", () => {
  it("the cap replaces ceiling times rounds only while it is set", () => {
    expect(messageBarMicro({ maxToolRounds: 3 }, 7_000)).toBe(21_000);
    for (const maxToolRounds of [1, 3]) expect(messageBarMicro({ maxToolRounds, messageCapMicro: 25_000 }, 141_280)).toBe(25_000);
    expect(messagesLeft({}, 100_000, 2_500)).toBe(40);
    expect(messagesLeft({}, 100_000, null)).toBe(20);
    // A cheap history of today's model never inflates the count of the first day.
    expect(messagesLeft({ messageCapMicro: 25_000 }, 100_000, 700)).toBe(4);
    expect(messagesLeft({ messageCapMicro: 25_000 }, 24_999, 700)).toBe(0);
  });
});

describe("copy: true for a paying learner while the switch is on, unchanged for everyone else", () => {
  const LANGS: MentorUiLang[] = ["de", "en", "ru", "uk", "tr", "ar"];
  const u = { state: "ok", credits_left: 60, messages_left_estimate: 12, admit_min_credits: 5, next_expiry: null, sources: ["pro_included"], subscriptions: [], can_buy: true } as MentorUsageResponse;
  const offer: MentorPackageOffer = { package_id: "mentor_plus", kind: "subscription", credits: 400, messages_estimate: 400, price_eur_cents: 990, period_days: 30, valid_days: 33 };

  it("the pill says at most 5 credits only when the server sends the cap", () => {
    for (const lang of LANGS) {
      const today = usageView(u, lang).messagesText;
      const paid = usageView({ ...u, message_cap_credits: 5 }, lang).messagesText;
      expect(paid, lang).toContain("5");
      expect(paid, lang).not.toBe(today);
      expect(paid, lang).not.toMatch(/[\u2012-\u2015]| - |!|\{/);
      expect(messageCostText(undefined, lang)).toBeNull();
    }
    expect(usageView(u, "de").messagesText).toBe("Eine kurze Frage kostet meist weniger als einen Credit, lange Antworten mehr.");
    expect(usageView({ ...u, message_cap_credits: 5 }, "de").messagesText).toBe("Eine Nachricht kostet so viel, wie die Antwort verbraucht, höchstens 5 Credits. Zum Start brauchen Sie 5 Credits.");
  });

  it("an offer counts messages at the cap, the price and the credits stay", () => {
    expect(conservativeMessageFloor(offer)).toBe(400);
    expect(conservativeMessageFloor({ ...offer, message_cap_credits: 5 })).toBe(80);
    const [today, paid] = [offerView(offer, "de"), offerView({ ...offer, message_cap_credits: 5 }, "de")];
    expect(today.messagesText).toBe("mindestens etwa 400 Nachrichten");
    expect(paid.messagesText).toBe("mindestens etwa 80 Nachrichten");
    expect({ ...paid, messagesText: "" }).toEqual({ ...today, messagesText: "" });
  });

  it("the packages API adds the cap only under the paid rule", () => {
    const rowOf = (id: MentorPackageId, grant: number, price: number): CreditPackageRow => ({ package_id: id, kind: "subscription", grant_micro: grant, period_days: 30, expiry_days: 33, price_eur_cents: price, active: true, provisional: false, sort: 1, note: null });
    const catalogue = new Map<MentorPackageId, CreditPackageRow>([["mentor_basis", rowOf("mentor_basis", 750_000, 490)]]);
    const env = { WHOP_PLAN_MENTOR_BASIS: "plan_x" };
    const today = buildOffers(catalogue, { packagesEnabled: true, topupsEnabled: false }, 700, env);
    expect(today).toEqual([{ package_id: "mentor_basis", kind: "subscription", credits: 150, messages_estimate: 1071, price_eur_cents: 490, period_days: 30, valid_days: 33 }]);
    expect(buildOffers(catalogue, { packagesEnabled: true, topupsEnabled: false, messageCapMicro: 25_000 }, 700, env)).toEqual([{ ...today[0], messages_estimate: 30, message_cap_credits: 5 }]);
  });

  it("the packages page reads the same line; without the cap the old explainer stays", () => {
    const page = readFileSync(resolve("src/components/mentor/PackagesScreen.tsx"), "utf8");
    expect(page).toContain('messageCostText(list[0]?.message_cap_credits, lang) ?? mentorT("pkg_credits_explainer", lang)');
    expect(mentorT("pkg_credits_explainer", "de")).toBe("Ein Credit entspricht etwa einer Nachricht. Kurze Fragen brauchen weniger, lange Antworten mehr.");
  });
});

describe("the cap over many random messages (in-memory twin of the SQL)", () => {
  it("the learner pays min(5 credits, their calls), the ledger the full cost, and no hold or debt stays", () => {
    let seed = 20261230;
    const rand = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed % n; };
    const ledger = new InMemoryLedger(() => NOW.getTime());
    ledger.grant({ userId: USER, packageId: "mentor_plus", kind: "subscription", source: "whop_payment", sourceId: "p1", micro: 9_000_000, startsAt: new Date(NOW.getTime() - 1), expiresAt: new Date(NOW.getTime() + 1e9) });
    let spent = 0;
    let started = 0;
    for (let i = 0; i < 400; i++) {
      const id = `77777777-7777-4777-8777-${String(i).padStart(12, "0")}`;
      const before = ledger.available(USER);
      const first = ledger.reserveMessage(USER, id, 0, 141_280, 25_000);
      expect(first.ok).toBe(before >= 25_000);
      if (!first.ok) continue;
      started++;
      const calls = Array.from({ length: 1 + rand(5) }, (_, callIndex) => ({ callIndex, actualMicro: rand(3) === 0 ? rand(90_000) : rand(9_000), usage: usage(1, 1), billUser: rand(4) !== 0 }));
      for (const c of calls.slice(1)) expect(ledger.reserveMessage(USER, id, c.callIndex, 141_280, 25_000).ok).toBe(true);
      const total = calls.reduce((s, c) => s + c.actualMicro, 0);
      const theirs = calls.reduce((s, c) => s + (c.billUser ? c.actualMicro : 0), 0);
      const r = ledger.settleMessage(id, calls);
      expect(r).toMatchObject({ ok: true, userMicro: Math.min(25_000, theirs), houseMicro: total - Math.min(25_000, theirs), overrun: false });
      spent += total;
      expect(ledger.available(USER)).toBe(before - r.userMicro!);
      expect(ledger.entries.filter((e) => e.key.includes(id)).reduce((s, e) => s + e.hold, 0)).toBe(0);
    }
    expect(started).toBeGreaterThan(100);
    expect(ledger.spendMicro()).toBe(spent);
    expect([ledger.reservedOf(USER), ledger.debtOf(USER), ledger.reconciles(USER)]).toEqual([0, 0, true]);
  });
});
