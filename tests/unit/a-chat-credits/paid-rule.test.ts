/**
 * a-chat-credits ([name], 30 Dec 2026): paying learners get the better model and pay at most 5 credits a message.
 * The chat and usage handlers and the real turn loop over the in-memory ledger; no network, no model call.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AiEmptyText, AiRefusal, AiTimeout, AiUpstream, buildRequestBody, validateCallParams, type CallClaudeParams } from "@/lib/ai/anthropic";
import { MODEL_IDS } from "@/lib/ai/pricing";
import { handleMentorChat, type ChatHandlerDeps } from "@/app/api/mentor/chat/handler";
import { MENTOR_MESSAGE_CAP_MICRO, readMentorConfig, type MentorConfig } from "@/lib/mentor/config";
import { readFreeCreditConfig } from "@/lib/mentor/credits/free-credits";
import { readHouseCostThisMonth } from "@/lib/mentor/credits/house-cap";
import { createTestMessageMeter, createTestMeter } from "@/lib/mentor/test-meter";
import { GOOD, REQ_B, USER, ask, chatSetup, goldenRun, post, readUsage, rpc, sent, usage, usageDeps, type ChatSetup, type SetupOptions, type Step } from "./setup";

const CAP = 25_000;
const ON: Partial<MentorConfig> = { paidModelEnabled: true, modelPaid: MODEL_IDS.SONNET_5_6 };
const golden = JSON.parse(readFileSync(resolve(__dirname, "fixtures/switch-off.json"), "utf8")) as Record<string, unknown>;
const only = (o: Record<string, unknown>, prefix: string) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith(prefix))));
const payer = async () => ({ ok: true as const, userId: USER, paidAccess: true, paying: async () => true });

/** A paying account with the switch on. The meter follows the decision the handler hands over. */
function paidSetup(steps: Step[], opts: SetupOptions = {}, over: Partial<ChatHandlerDeps> = {}): ChatSetup {
  const s = chatSetup(steps, { ...opts, cfg: { ...ON, ...opts.cfg } }, { authenticate: payer, ...over });
  s.deps.meterFor = (userId, capMicro) => (capMicro ? createTestMessageMeter(s.env.ledger, userId, capMicro) : createTestMeter(s.env.ledger, userId));
  return s;
}
const final = (r: Awaited<ReturnType<typeof ask>>) => r.events!.at(-1) as unknown as Record<string, unknown>;
const costs = (s: ChatSetup) => s.env.ledger.entries.filter((e) => e.cost !== null).map((e) => [e.kind, e.cost, e.source]);
const available = (s: ChatSetup) => s.env.ledger.available(USER);

// Sonnet 5.6 prices: input 2, output 10, cache write 2.5, cache read 0.1 micro-USD a token.
const CHEAP: Step = { text: "Online über das Portal.", usage: usage(200, 500, { cache_read_input_tokens: 14_000 }) }; // 400 + 5,000 + 1,400 = 6,800
const DEAR: Step = { text: "Online über das Portal.", usage: usage(200, 1_000, { cache_creation_input_tokens: 14_000 }) }; // 400 + 10,000 + 35,000 = 45,400
const TOOL = (id: string): Step => ({ text: "", toolUses: [{ id, name: "get_dates" }], usage: usage(1_000, 600, { cache_read_input_tokens: 10_000 }) }); // 2,000 + 6,000 + 1,000 = 9,000
const CUT: Step = { text: "Die Anmeldung läuft online. Danach", stopReason: "max_tokens", usage: usage(1_000, 1_500) }; // 2,000 + 15,000 = 17,000

describe("rule 1: the switch, the model and the staff list", () => {
  it("only the literal true switches on; the defaults are off, Sonnet 5.6 and no list", () => {
    for (const v of [undefined, "", "1", "TRUE", "yes", "on"]) expect(readMentorConfig({ MENTOR_PAID_MODEL_ENABLED: v }).paidModelEnabled, String(v)).toBe(false);
    expect(readMentorConfig({ MENTOR_PAID_MODEL_ENABLED: "true" })).toMatchObject({ paidModelEnabled: true, modelPaid: "claude-sonnet-5-6", paidModelUserIds: null });
    expect(readMentorConfig({ MENTOR_MODEL_PAID: " claude-opus-5-6 " }).modelPaid).toBe("claude-opus-5-6");
    // The cap belongs to one message, never to the environment.
    expect("messageCapMicro" in readMentorConfig({ MENTOR_PAID_MODEL_ENABLED: "true" })).toBe(false);
    expect(MENTOR_MESSAGE_CAP_MICRO).toBe(CAP);
  });

  it("a list that names nobody valid admits nobody, never everybody", () => {
    expect(readMentorConfig({ MENTOR_PAID_MODEL_USER_IDS: "  " }).paidModelUserIds).toBeNull();
    expect(readMentorConfig({ MENTOR_PAID_MODEL_USER_IDS: "azza@example.org, 123" }).paidModelUserIds).toEqual([]);
    expect(readMentorConfig({ MENTOR_PAID_MODEL_USER_IDS: ` ${USER.toUpperCase()} ,bad` }).paidModelUserIds).toEqual([USER]);
  });

  it("switch on: free accounts are byte for byte today's", async () => {
    expect(only(await goldenRun(ON), "free")).toBe(only(golden, "free"));
  });

  it("no price row, not on the list, a trial or an unreadable decision: today's model and today's rule", async () => {
    const cases: Array<[string, Partial<MentorConfig>, Partial<ChatHandlerDeps>]> = [
      ["no price row", { ...ON, modelPaid: "claude-sonnet-9" }, { authenticate: payer }],
      ["not on the list", { ...ON, paidModelUserIds: [REQ_B] }, { authenticate: payer }],
      ["empty list", { ...ON, paidModelUserIds: [] }, { authenticate: payer }],
      ["trial, reward or Pro by hand", ON, { authenticate: async () => ({ ok: true, userId: USER, paidAccess: true, paying: async () => false }) }],
      ["decision unreadable", ON, { authenticate: async () => ({ ok: true, userId: USER, paidAccess: true, paying: async () => { throw new Error("db"); } }) }],
      ["route without the check", ON, { authenticate: async () => ({ ok: true, userId: USER, paidAccess: true }) }],
    ];
    const paidChats = Object.fromEntries(Object.entries(golden).filter(([k]) => k.startsWith("paid") && !k.includes("usage at")));
    for (const [name, cfg, over] of cases) {
      const run = await goldenRun(cfg, over);
      for (const k of Object.keys(paidChats)) expect(JSON.stringify(run[k]), `${name}: ${k}`).toBe(JSON.stringify(paidChats[k]));
    }
  });

  it("a listed account gets the paid model", async () => {
    const s = paidSetup([CHEAP], { cfg: { paidModelUserIds: [USER] } });
    await ask(s);
    expect(sent(s)[0].model).toBe("claude-sonnet-5-6");
  });

  it("the paid request sends only what the model accepts", async () => {
    const s = paidSetup([TOOL("t1"), TOOL("t2"), CHEAP]);
    await ask(s);
    expect(s.env.claude.calls).toHaveLength(3);
    for (const c of s.env.claude.calls) {
      const { onMessageStart: _cb, timeoutMs: _t, ...params } = c;
      void _cb; void _t;
      expect(() => validateCallParams(params as CallClaudeParams)).not.toThrow();
      const body = buildRequestBody(params as CallClaudeParams);
      // Thinking cannot be switched off on Sonnet 5.6 and a sampling or budget field is a 400: none is sent.
      expect(Object.keys(body).sort()).toEqual(["max_tokens", "messages", "model", "output_config", "stream", "system", "tool_choice", "tools"]);
      expect(body).toMatchObject({ model: "claude-sonnet-5-6", max_tokens: 1500, output_config: { effort: "low" } });
      expect(["auto", "none"]).toContain((body.tool_choice as { type: string }).type);
    }
  });
});

describe("rule 2: one decision per message", () => {
  it("is asked once and used for the hold, every call, the booking and the receipt", async () => {
    let asked = 0;
    const caps: Array<number | undefined> = [];
    const s = paidSetup([TOOL("t1"), CUT, CHEAP], {}, { authenticate: async () => ({ ok: true, userId: USER, paidAccess: true, paying: async () => { asked++; return asked === 1; } }) });
    const meterFor = s.deps.meterFor;
    s.deps.meterFor = (u, cap) => { caps.push(cap); return meterFor(u, cap); };
    await ask(s);
    expect(asked).toBe(1);
    expect(caps).toEqual([CAP]);
    expect(sent(s).map((r) => r.model)).toEqual(Array(3).fill("claude-sonnet-5-6"));
  });
});

describe("rule 3: one message takes at most 25,000", () => {
  it("a cheap message pays its real cost", async () => {
    const s = paidSetup([CHEAP], { grantMicro: 100_000 });
    const f = final(await ask(s));
    expect(f).toMatchObject({ result: "answer", charged: true, credits_used: 1.36, credits_left: (100_000 - 6_800) / 5_000 });
    expect(costs(s)).toEqual([["settle", 6_800, undefined]]);
    expect(s.rows[0]).toMatchObject({ outcome: "answered", charged_micro: 6_800, house_micro: 0, calls: 1, charged: true });
  });

  it("a dear message pays exactly 25,000, the house the rest, and the sum is the full cost", async () => {
    const s = paidSetup([DEAR], { grantMicro: 100_000 });
    const f = final(await ask(s));
    expect(f).toMatchObject({ charged: true, credits_used: 5, credits_left: 15, messages_left_estimate: 3 });
    expect(costs(s)).toEqual([["settle", 25_000, undefined], ["house_cost", 20_400, "mentor_over_cap"]]);
    expect(s.env.ledger.spendMicro()).toBe(45_400);
    expect(s.rows[0]).toMatchObject({ charged_micro: 25_000, house_micro: 20_400, cold_cache: true });
    expect(s.env.ledger.reconciles(USER)).toBe(true);
    expect(s.env.ledger.reservedOf(USER)).toBe(0);
  });

  it("three rounds plus a retry: still at most 25,000, the cut-off attempt never counts toward the learner", async () => {
    const s = paidSetup([TOOL("t1"), TOOL("t2"), CUT, DEAR], { grantMicro: 25_000 });
    const f = final(await ask(s));
    expect(s.env.claude.calls).toHaveLength(4);
    expect(f).toMatchObject({ result: "answer", charged: true, credits_used: 5, credits_left: 0, retries: 1 });
    expect(costs(s)).toEqual([["settle", 9_000, undefined], ["settle", 9_000, undefined], ["house_cost", 17_000, "mentor_paid_house"], ["settle", 7_000, undefined], ["house_cost", 38_400, "mentor_over_cap"]]);
    expect(s.env.ledger.spendMicro()).toBe(9_000 + 9_000 + 17_000 + 45_400);
    expect(available(s)).toBe(0);
    expect(s.env.ledger.debtOf(USER)).toBe(0);
  });

  it("a refusal, a failure, a notice and a partly replaced answer cost the learner nothing", async () => {
    const cases: Array<[string, Step[]]> = [
      ["refusal", [{ throw: new AiRefusal("declined", { usage: usage(5_000, 100), stop_details: null, blocks: [], partialText: "" }) }]],
      ["timeout twice", [0, 1].map(() => ({ throw: new AiTimeout("slow", {}) }))],
      ["empty twice", [0, 1].map(() => ({ throw: new AiEmptyText("no text", { usage: usage(5_000, 1_500), stop_reason: "max_tokens", blocks: [] }) }))],
      ["replaced", [{ text: "Die Gebühr beträgt 9999 Euro.", usage: usage(5_000, 200) }, { text: "Die Gebühr beträgt 9999 Euro.", usage: usage(5_000, 200) }]],
    ];
    for (const [name, steps] of cases) {
      const s = paidSetup(steps, { grantMicro: 25_000 });
      await ask(s);
      expect(available(s), name).toBe(25_000);
      expect(s.env.ledger.reservedOf(USER), name).toBe(0);
      expect(costs(s).every(([kind, , source]) => kind === "house_cost" && source === "mentor_paid_house"), name).toBe(true);
      expect(s.env.ledger.spendMicro(), name).toBeGreaterThan(0);
    }
    const s = paidSetup([{ throw: new AiUpstream("overloaded", { reachedModel: false, status: 529 }) }], { grantMicro: 25_000 });
    await ask(s);
    expect(available(s)).toBe(25_000);
    expect(costs(s)).toEqual([]);
  });

  it("a retry that never reaches the model delivers the first answer, and the hold is closed", async () => {
    const s = paidSetup([CUT, { throw: new AiUpstream("overloaded", { reachedModel: false, status: 529 }) }], { grantMicro: 30_000 });
    const f = final(await ask(s));
    expect(f).toMatchObject({ result: "answer", charged: true, credits_used: 3.4 });
    expect(costs(s)).toEqual([["settle", 17_000, undefined]]);
    expect(s.env.ledger.reservedOf(USER)).toBe(0);
  });

  it("a booking that fails once is tried again; failing twice leaves the learner uncharged and the sweep books it in full", async () => {
    const once = paidSetup([DEAR], { grantMicro: 50_000 });
    const meterFor = once.deps.meterFor;
    const failing = (times: number, s: ChatSetup) => (u: string, cap?: number) => {
      const m = meterFor(u, cap);
      const inner = createTestMessageMeter(s.env.ledger, u, cap!);
      let left = times;
      return { ...m, settleMessage: async (...a: Parameters<NonNullable<typeof m.settleMessage>>) => (left-- > 0 ? { ok: false, userMicro: null, houseMicro: null, overrun: false, reason: "db_error" as const } : inner.settleMessage!(...a)) };
    };
    once.deps.meterFor = failing(1, once);
    expect(final(await ask(once))).toMatchObject({ credits_used: 5 });
    const twice = paidSetup([DEAR], { grantMicro: 50_000 });
    twice.deps.meterFor = (u, cap) => ({ ...createTestMessageMeter(twice.env.ledger, u, cap!), settleMessage: async () => ({ ok: false, userMicro: null, houseMicro: null, overrun: false, reason: "db_error" as const }) });
    expect(final(await ask(twice))).toMatchObject({ charged: false, credits_used: 0 });
    expect(twice.turnAlerts.map((a) => a.kind)).toContain("settle_failed");
    twice.env.ledger.sweepUser(USER, -1);
    expect(available(twice)).toBe(50_000);
    expect(twice.env.ledger.spendMicro()).toBeGreaterThanOrEqual(45_400 - 25_000);
  });
});

describe("rule 4: 5 credits start a message, and one function says so everywhere", () => {
  it("25,000 starts whatever the ceiling and the rounds are, 24,999 does not", async () => {
    for (const maxToolRounds of [1, 2, 3]) {
      const yes = paidSetup([CHEAP], { grantMicro: 25_000, cfg: { maxToolRounds } });
      expect((await ask(yes)).status, `rounds ${maxToolRounds}`).toBe(200);
    }
    const no = paidSetup([CHEAP], { grantMicro: 24_999 });
    const r = await ask(no);
    expect(r).toEqual({ status: 402, body: { error: "credits_exhausted", packages_url: "/mentor/packages", admit_min_credits: 5, credits_left: 4.9998 } });
    expect(no.env.claude.calls).toHaveLength(0);
    expect((await ask(paidSetup([CHEAP], { grantMicro: 0 }))).body).toEqual({ error: "credits_required", packages_url: "/mentor/packages" });
  });

  it("/usage, the 402 and the admission agree at every balance", async () => {
    for (const grantMicro of [500_000, 60_000, 49_999, 25_000, 24_999, 3_000]) {
      const u = await readUsage(usageDeps({ grantMicro, cfg: ON }, { authenticate: payer }));
      const chat = await ask(paidSetup([CHEAP], { grantMicro }));
      expect(u.admit_min_credits, `${grantMicro}`).toBe(5);
      expect(u.message_cap_credits).toBe(5);
      expect(u.messages_left_estimate).toBe(Math.floor(grantMicro / CAP));
      expect(u.state === "exhausted", `${grantMicro}`).toBe(chat.status === 402);
      expect((u.messages_left_estimate as number) > 0, `${grantMicro}`).toBe(chat.status === 200);
      if (chat.status === 402) expect(chat.body!.admit_min_credits).toBe(u.admit_min_credits);
    }
    expect((await readUsage(usageDeps({ grantMicro: 40_000, cfg: ON }, { authenticate: payer }))).state).toBe("low");
  });

  it("the test list names the team: no payment asked, paid access still needed", async () => {
    const cfg = { paidModelUserIds: [USER] };
    const team = paidSetup([CHEAP], { cfg }, { authenticate: async () => ({ ok: true, userId: USER, paidAccess: true, paying: async () => false }) });
    await ask(team);
    expect(team.env.claude.calls[0].model).toBe("claude-sonnet-5-6");
    const free = paidSetup([CHEAP], { cfg }, { authenticate: async () => ({ ok: true, userId: USER, paidAccess: false, paying: async () => false }) });
    await ask(free);
    expect(free.env.claude.calls[0].model).not.toBe("claude-sonnet-5-6");
  });

  it("/usage is today's for a free account, a trial and an unreadable decision", async () => {
    for (const authenticate of [
      async () => ({ ok: true as const, userId: USER, paidAccess: false }),
      async () => ({ ok: true as const, userId: USER, paidAccess: true, paying: async () => false }),
      async () => ({ ok: true as const, userId: USER, paidAccess: true, paying: async () => { throw new Error("db"); } }),
    ]) expect(JSON.stringify(await readUsage(usageDeps({ cfg: ON }, { authenticate })))).toBe(JSON.stringify(golden["free: usage at 500000"]));
  });

  it("a started message is never cut for lack of credits", async () => {
    // 25,000 held, nothing else in the wallet, four dear calls: all of them run.
    const dearTool = (id: string): Step => ({ text: "", toolUses: [{ id, name: "get_dates" }], usage: DEAR && usage(200, 1_000, { cache_creation_input_tokens: 14_000 }) });
    const s = paidSetup([dearTool("t1"), dearTool("t2"), CUT, DEAR], { grantMicro: 25_000 });
    expect(final(await ask(s))).toMatchObject({ result: "answer", credits_used: 5 });
    expect(s.env.claude.calls).toHaveLength(4);
  });

  it("the hint names the same most a next message can cost", async () => {
    const s = paidSetup([{ text: "Denken Sie an den Zeitverlauf.", usage: usage(500, 250) }]);
    const f = final(await ask(s, { ...GOOD, mode: "explain", question_id: 7, answered: false, explain_action: "hint", hint_count: 0 }));
    expect(f.explain_hint).toEqual({ hints_used: 1, next_credit_cost: 5 });
  });
});

describe("rule 5: no wallet below zero", () => {
  it("two messages at once with 25,000: one starts, the other is told 0 credits are free", async () => {
    const s = paidSetup([CHEAP, CHEAP], { grantMicro: 25_000 });
    let n = 0;
    s.deps.newRequestId = () => (n++ === 0 ? GOOD.client_request_id : REQ_B);
    const [a, b] = await Promise.all([handleMentorChat(post(), s.deps), handleMentorChat(post({ ...GOOD, client_request_id: REQ_B }), s.deps)]);
    await Promise.all([a, b].filter((r) => r.status === 200).map((r) => r.text()));
    await Promise.all(s.tasks);
    expect([a.status, b.status].sort()).toEqual([200, 402]);
    const refused = (await (a.status === 402 ? a : b).json()) as Record<string, unknown>;
    expect(refused).toMatchObject({ error: "credits_exhausted", admit_min_credits: 5 });
    expect(s.env.claude.calls).toHaveLength(1);
    expect(available(s)).toBe(25_000 - 6_800);
    expect(s.env.ledger.debtOf(USER)).toBe(0);
  });

  it("two dear messages with 50,000 both run and end at exactly zero", async () => {
    const s = paidSetup([DEAR, DEAR], { grantMicro: 50_000 });
    let n = 0;
    s.deps.newRequestId = () => (n++ === 0 ? GOOD.client_request_id : REQ_B);
    const both = await Promise.all([handleMentorChat(post(), s.deps), handleMentorChat(post({ ...GOOD, client_request_id: REQ_B }), s.deps)]);
    await Promise.all(both.map((r) => r.text()));
    await Promise.all(s.tasks);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(available(s)).toBe(0);
    expect(s.env.ledger.debtOf(USER)).toBe(0);
    expect(s.env.ledger.reconciles(USER)).toBe(true);
  });

  it("a database error at the hold or at a later call means no call", async () => {
    const first = paidSetup([CHEAP]);
    first.deps.meterFor = (u, cap) => { const m = createTestMessageMeter(first.env.ledger, u, cap!); return { ...m, reserve: async (...a) => { first.env.ledger.failNext = true; return m.reserve(...a); } }; };
    expect(await ask(first)).toEqual({ status: 503, body: { error: "reserve_failed" } });
    expect(first.env.claude.calls).toHaveLength(0);
    const later = paidSetup([TOOL("t1"), CHEAP]);
    later.deps.meterFor = (u, cap) => { const m = createTestMessageMeter(later.env.ledger, u, cap!); return { ...m, reserve: async (id, i, c) => { if (i > 0) later.env.ledger.failNext = true; return m.reserve(id, i, c); } }; };
    expect(final(await ask(later))).toMatchObject({ type: "error", error: "reserve_failed", credits_deducted: false });
    expect(later.env.claude.calls).toHaveLength(1);
    expect(available(later)).toBe(500_000);
    expect(later.env.ledger.reservedOf(USER)).toBe(0);
  });
});

describe("rule 6: the full cost is counted, the house cap is not tripped", () => {
  const house = (s: ChatSetup) => readHouseCostThisMonth({ from: () => {
    const eq: Record<string, unknown> = {};
    let ending = "";
    const q = { select: () => q, eq: (c: string, v: unknown) => { eq[c] = v; return q; }, gte: () => q, like: (_c: string, v: string) => { ending = v.replace("%", ""); return q; },
      limit: async () => ({ data: s.env.ledger.entries.filter((e) => e.userId === eq.user_id && e.kind === eq.kind && (eq.source === undefined || (e.source ?? "mentor_call") === eq.source) && e.key.endsWith(ending))
        .map((e) => ({ cost_micro: e.cost, request_id: /[0-9a-f-]{36}/.exec(e.key)?.[0] ?? null })), error: null }) };
    return q;
  } }, USER, s.env.deps.clock.now());

  it("twenty dear messages: USD 0.9 in the ledger, 0 toward the per-account house cap, the daily limit stays 60", async () => {
    const limits: unknown[] = [];
    const client = rpc({ mentor_reserved_attempt: (a?: Record<string, unknown>) => { limits.push(a?.p_per_day); return { ok: true, day_used: 1, minute_used: 1 }; } });
    const s = paidSetup(Array(21).fill(DEAR), { grantMicro: 600_000 }, {
      rpc: client, betaAllowed: async () => false, scopeReads: () => ({ paidAccess: async () => true, holdsLiveLot: async () => true }),
      freeCredits: readFreeCreditConfig({ MENTOR_HOUSE_GRANTS_SCOPE: "signed_in" }),
    });
    s.deps.config = { ...s.deps.config, accessScope: "signed_in", packagesEnabled: true };
    s.deps.houseCostThisMonth = () => house(s);
    let n = 0;
    const id = () => `66666666-6666-4666-8666-${String(n).padStart(12, "0")}`;
    s.deps.newRequestId = id;
    for (n = 1; n <= 21; n++) expect((await ask(s, { ...GOOD, client_request_id: id() })).status, `message ${n}`).toBe(200);
    expect(s.env.ledger.spendMicro()).toBe(21 * 45_400);
    expect(await house(s)).toBe(0);
    expect(limits).toEqual(Array(21).fill(60));
  });

  it("L1: ten crashed messages of the paid rule count nothing toward the cap; a crashed message of today's rule does", async () => {
    const s = paidSetup([], { grantMicro: 600_000 });
    const meter = createTestMessageMeter(s.env.ledger, USER, CAP);
    for (let i = 0; i < 10; i++) expect((await meter.reserve(`66666666-6666-4666-8666-${String(i).padStart(12, "0")}`, 0, 141_280)).ok).toBe(true);
    expect((await createTestMeter(s.env.ledger, USER).reserve(REQ_B, 0, 7_000)).ok).toBe(true);
    s.env.ledger.sweepUser(USER, -1);
    expect(s.env.ledger.entries.filter((e) => e.kind === "house_cost" && !e.source).map((e) => e.cost)).toEqual([...Array(10).fill(CAP), 7_000]);
    expect(await house(s)).toBe(7_000);
  });

  it("a house cost of today's model still counts toward the cap", async () => {
    const s = chatSetup([{ throw: new AiRefusal("declined", { usage: usage(1_200, 40), stop_details: null, blocks: [], partialText: "" }) }]);
    await ask(s);
    expect(await house(s)).toBe(140);
  });

  it("the monthly spend cap still stops a paying learner before any hold or call", async () => {
    const s = paidSetup([CHEAP], {}, { rpc: rpc({ ai_spend_month: 60_000_000 }) });
    expect(await ask(s)).toEqual({ status: 503, body: { error: "global_cap" } });
    expect(s.env.claude.calls).toHaveLength(0);
    expect(s.env.ledger.entries.map((e) => e.kind)).toEqual(["grant"]);
  });
});

describe("rule 7: the rate limits stay", () => {
  it("6 a minute and 60 a day are asked for, and a refusal gives the hold back", async () => {
    const asked: unknown[] = [];
    const s = paidSetup([CHEAP], { grantMicro: 25_000 }, { rpc: rpc({ mentor_reserved_attempt: (a?: Record<string, unknown>) => { asked.push([a?.p_per_min, a?.p_per_day]); return { ok: false, reason: "rate_limited_day", minute_used: 1, day_used: 60 }; } }) });
    expect((await ask(s)).status).toBe(429);
    expect(asked).toEqual([[6, 60]]);
    expect(available(s)).toBe(25_000);
    expect(s.env.claude.calls).toHaveLength(0);
  });
});
