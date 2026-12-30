/**
 * a-chat-credits: who counts as paying (rule 2), the RPC meter of one message, and the lines a paying
 * learner reads while the switch is on. Pure and in memory.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { RpcClient } from "@/lib/ai/limits";
import { conservativeMessageFloor, messageCostText, offerView, usageView } from "@/components/mentor/view-model";
import { freeCreditsCopy } from "@/lib/free-credits-copy";
import { accountCostLine, landingWhatText } from "@/lib/gratis-cost-line";
import { mentorT, type MentorUiLang } from "@/lib/i18n-mentor";
import type { CreditPackageRow, MentorPackageId, MentorPackageOffer, MentorUsageResponse } from "@/lib/mentor/contract";
import { MENTOR_MESSAGE_CAP_MICRO, messageBarMicro, messagesLeft } from "@/lib/mentor/config";
import { buildOffers } from "@/lib/mentor/credits/packages";
import { interpretSettleMessage } from "@/lib/mentor/ledger";
import { createMessageMeter } from "@/lib/mentor/meter";
import { paidTimeRunning, readPaying } from "@/lib/mentor/paid-model";
import { InMemoryLedger } from "@/lib/mentor/test-meter";
import { REQ_A, USER, usage } from "./setup";

const NOW = new Date("2026-12-30T04:00:00Z");
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();
type Row = Parameters<typeof paidTimeRunning>[0][number];
const row = (over: Partial<Row>): Row => ({ id: "s1", user_id: USER, tier: "flex_month", status: "active", payment_provider: "whop", amount_cents: 2400, provider_payment_id: "pay_1", granted_payment_ids: null, started_at: days(-1), expires_at: days(2), ...over });

describe("rule 2: only a captured payment is paying", () => {
  const reverse = row({ tier: "reverse_trial", payment_provider: "trial", amount_cents: 0 });
  const card = row({ tier: "flex_month_trial", amount_cents: 0 });
  const seat = row({ tier: "seed_seat", payment_provider: "seat", amount_cents: 0 });
  const legacy = row({ tier: "notes_free_trial", payment_provider: "trial", amount_cents: null });
  const byHand = row({ tier: "half_year", payment_provider: "manual", amount_cents: 0, expires_at: days(180) });

  it("trials, a seat, Pro by hand, a reward (no row) and the team keep today's model", () => {
    for (const r of [reverse, card, seat, legacy, byHand]) expect(paidTimeRunning([r], NOW), String(r.tier)).toBe(false);
    expect(paidTimeRunning([reverse, seat, byHand], NOW)).toBe(false);
    expect(paidTimeRunning([], NOW)).toBe(false);
  });

  it("money on a running row is paying: a plan, the converted card trial, a plan beside a seat, a hand sale", () => {
    expect(paidTimeRunning([row({})], NOW)).toBe(true);
    expect(paidTimeRunning([row({ expires_at: null })], NOW)).toBe(true);
    expect(paidTimeRunning([{ ...card, granted_payment_ids: [{ payment_id: "pay_2", amount_cents: 2400 }] }], NOW)).toBe(true);
    expect(paidTimeRunning([seat, row({ tier: "half_year" })], NOW)).toBe(true);
    expect(paidTimeRunning([row({ tier: "half_year", payment_provider: "manual", amount_cents: 10_000 })], NOW)).toBe(true);
  });

  it("a cancelled plan pays to its paid end; ended, refunded and undated cancelled rows do not", () => {
    expect(paidTimeRunning([row({ status: "cancelled" })], NOW)).toBe(true);
    expect(paidTimeRunning([row({ status: "cancelled", expires_at: days(-1) }), reverse], NOW)).toBe(false);
    expect(paidTimeRunning([row({ status: "cancelled", expires_at: null })], NOW)).toBe(false);
    expect(paidTimeRunning([row({ expires_at: days(-1) })], NOW)).toBe(false);
    for (const status of ["expired", "refunded"]) expect(paidTimeRunning([row({ status })], NOW), status).toBe(false);
  });

  it("reads the account's rows; a read error is thrown, never read as paying", async () => {
    const db = (result: { data: unknown; error: unknown }) => ({ from: () => { const q = { select: () => q, eq: () => q, in: () => q, order: () => q, limit: async () => result }; return q; } }) as never;
    expect(await readPaying(db({ data: [row({})], error: null }), USER, NOW)).toBe(true);
    expect(await readPaying(db({ data: [reverse], error: null }), USER, NOW)).toBe(false);
    await expect(readPaying(db({ data: null, error: { code: "57014" } }), USER, NOW)).rejects.toThrow("57014");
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
    const line = "Eine Nachricht kostet so viel, wie die Antwort verbraucht, höchstens 5 Credits. Zum Start brauchen Sie mindestens 5 Credits Guthaben.";
    expect(usageView({ ...u, message_cap_credits: 5, messages_left_estimate: 0 }, "de").messagesText).toBe(line);
    expect(usageView({ ...u, message_cap_credits: 5, messages_left_estimate: 40 }, "de").messagesText).toBe(`${line} Nachrichten mit Ihrem Guthaben: mindestens 40.`);
    // Without the cap the count is never shown.
    expect(usageView({ ...u, messages_left_estimate: 40 }, "en").messagesText).not.toContain("40");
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

describe("L3: the code page tells a paying learner what a message costs them", () => {
  const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

  it("an account with the message cap reads the mentor's own line, in German and in English", async () => {
    for (const [lang, line, old] of [
      ["de", "Eine Nachricht kostet so viel, wie die Antwort verbraucht, höchstens 5 Credits. Zum Start brauchen Sie mindestens 5 Credits Guthaben.", "etwa einen Credit"],
      ["en", messageCostText(5, "en")!, "about one credit"],
    ] as const) {
      const cost = await accountCostLine(lang, reply({ message_cap_credits: 5 }));
      expect(cost).toBe(line);
      const text = landingWhatText(lang, cost);
      expect(text).not.toContain(old);
      expect(text.endsWith(line)).toBe(true);
      expect(text).not.toMatch(/[\u2013\u2014]/);
      // Only the cost sentence changes.
      expect(text.replace(line, freeCreditsCopy(lang).landingCost)).toBe(freeCreditsCopy(lang).landingWhat);
    }
  });

  it("no cap, an error or no answer: today's text, letter for letter", async () => {
    const reads = [reply({ credits_left: 40 }), reply({ message_cap_credits: 0 }), reply({ message_cap_credits: "5" }), reply(null), reply({ message_cap_credits: 5 }, 503), async () => { throw new Error("offline"); }];
    for (const read of reads) expect(await accountCostLine("de", read)).toBeNull();
    expect(landingWhatText("de", null)).toBe("Der KI-Mentor beantwortet Fragen zu Prüfungsterminen, Fristen und Regeln mit Verweis auf die offizielle Quelle und erklärt Übungsfragen, die Sie in MedPrüf beantwortet haben. Eine Frage an den Mentor kostet meist etwa einen Credit.");
    expect(landingWhatText("en", null)).toBe("The AI Mentor answers questions about exam dates, deadlines and rules with a link to the official source, and explains practice questions you have answered in MedPrüf. One question to the mentor usually costs about one credit.");
  });

  it("the page asks only for a signed in visitor of a credit code", () => {
    const page = readFileSync(resolve("src/app/gratis/[code]/GratisClient.tsx"), "utf8");
    expect(page).toContain("if (!signedIn || !campaign || seat) return;");
    expect(page).toContain('accountCostLine(lang, () => authFetch("/api/mentor/usage", { skipAuthRedirect: true }))');
    expect(page).toContain("seat ? sc.what : landingWhatText(lang, costLine)");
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
