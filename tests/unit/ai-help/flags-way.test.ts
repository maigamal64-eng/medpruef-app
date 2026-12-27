/** assistant-1225, SPEC section 2: the switches, the way a learner can get an answer, and the route. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { createFakeSupabase, eqVal, type FakeCall } from "../helpers/fake-supabase";

const UID = "11111111-1111-4111-8111-111111111111";
const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();

const h = vi.hoisted(() => ({
  sb: null as unknown,
  session: null as string | null,
  guard: null as unknown,
  guardCalls: 0,
  admit: 21_000 as number | null | Error,
  welcomeWarnings: 0,
  flags: {} as Record<string, boolean | Error>,
  reads: [] as string[],
}));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.sb }));
vi.mock("@/lib/auth-guard", () => ({
  resolveOptionalUser: () => h.session,
  requireUser: async () => { h.guardCalls++; return h.guard; },
  isPaidAccess: (g: { tier: string; role: string }) => g.role === "admin" || g.tier === "pro",
}));
vi.mock("@/lib/admin/flags", () => ({
  flag: async (key: string) => {
    h.reads.push(key);
    const v = h.flags[key];
    if (v instanceof Error) throw v;
    return v === true;
  },
}));

// The bar of a new mentor message (turn.ts freshMessageAdmissionMicro): 4.2 credits.
vi.mock("@/lib/mentor/turn", () => ({ freshMessageAdmissionMicro: () => { if (h.admit instanceof Error) throw h.admit; return h.admit; } }));
vi.mock("@/lib/mentor/guard", () => ({ resolveMentorServices: () => ({ brain: {} }) }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: () => { h.welcomeWarnings++; }, captureException: () => {} }));

import { AI_HELP_FLAGS, aiHelpFlagOn } from "@/lib/ai-help/flags";
import { GET } from "@/app/api/ai-help/switches/route";

interface World {
  lots?: Array<Record<string, unknown>>;
  welcomeLot?: boolean;
  user?: Record<string, unknown>;
  answered?: number;
  monthLots?: number;
  fail?: string;
  allow?: boolean | null;
}
let calls: FakeCall[] = [];
function world(w: World = {}) {
  const fake = createFakeSupabase((c) => {
    if (w.fail === c.table) return { error: { code: "57014", message: "timeout" } };
    if (c.table === "ai_mentor_beta_override") return { data: w.allow == null ? null : { allowed: w.allow } };
    if (c.table === "ai_credit_lot") {
      if (eqVal(c, "user_id") === UID) return { data: w.lots ?? [] };
      if (eqVal(c, "source_id") === UID) return { data: w.welcomeLot ? [{ id: "w" }] : [] };
      return { data: Array.from({ length: w.monthLots ?? 0 }, (_, i) => ({ id: String(i) })) };
    }
    if (c.table === "users") return { data: { id: UID, role: "user", tier: "free", tier_expires_at: null, email: "a@example.org", email_verified_at: null, telegram_id: null, is_banned: false, ...w.user } };
    if (c.table === "answer_history") return { data: Array.from({ length: w.answered ?? 0 }, (_, i) => ({ question_id: i + 1 })) };
    return {};
  });
  h.sb = fake.sb;
  calls = fake.calls;
}
const lot = (over: Record<string, unknown> = {}) => ({ source: "campaign_code", granted_micro: 500_000, spent_micro: 0, clawed_back_micro: 0, starts_at: at(-1), expires_at: at(20), ...over });
const guard = (over: Record<string, unknown> = {}) => ({ userId: UID, role: "user", tier: "free", tierExpiresAt: null, profile: { createdAt: at(-1) }, ...over });
const get = async () => {
  const res = await GET(new NextRequest("http://localhost/api/ai-help/switches"));
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  return res.json();
};
const OFF = { card: false, start: false, way: "none" };

beforeEach(() => {
  h.session = UID;
  h.guard = guard();
  h.guardCalls = 0;
  h.flags = { ai_card_help: true, mentor: true };
  h.reads = [];
  h.admit = 21_000;
  h.welcomeWarnings = 0;
  for (const [k, v] of Object.entries({
    AI_FEATURES_ENABLED: "true", AI_PROVIDER_MODE: "auto", MENTOR_ENABLED: "true", MENTOR_ACCESS_SCOPE: "signed_in", MENTOR_PACKAGES_ENABLED: "true",
    MENTOR_HOUSE_GRANTS_SCOPE: "signed_in", MENTOR_WELCOME_ENABLED: "true", MENTOR_WELCOME_MONTHLY_CAP: "", MENTOR_BETA_USER_IDS: "",
    EMAIL_CONFIRM_ENABLED: "true", REMINDER_LINK_SIGNING_SECRET: "x".repeat(40),
  })) vi.stubEnv(k, v);
  world();
});
afterEach(() => vi.unstubAllEnvs());

describe("aiHelpFlagOn", () => {
  it("names the switches of the spec", () => {
    expect(AI_HELP_FLAGS).toEqual({
      card: "ai_card_help", start: "mentor_start_v3", fixes: "ai_answer_fixes",
      modelExplain: "ai_model_explain", modelTranslate: "ai_model_translate", modelNotes: "ai_model_notes",
    });
  });
  it("is off without a row, on with it, off on a failed read", async () => {
    h.flags = {};
    expect(await aiHelpFlagOn("card", UID)).toBe(false);
    h.flags = { ai_card_help: true };
    expect(await aiHelpFlagOn("card", UID)).toBe(true);
    h.flags = { ai_card_help: new Error("db down") };
    expect(await aiHelpFlagOn("card", UID)).toBe(false);
  });
  it("the AI master off (or absent, or provider mode disabled) means off, without a read", async () => {
    for (const [k, v] of [["AI_FEATURES_ENABLED", "false"], ["AI_FEATURES_ENABLED", ""], ["AI_PROVIDER_MODE", "disabled"]]) {
      vi.stubEnv("AI_FEATURES_ENABLED", "true"); vi.stubEnv("AI_PROVIDER_MODE", "auto"); vi.stubEnv(k, v);
      expect(await aiHelpFlagOn("card", UID)).toBe(false);
    }
    expect(h.reads).toEqual([]);
  });
});

describe("GET /api/ai-help/switches", () => {
  it("signed out: everything off, no read", async () => {
    h.session = null;
    expect(await get()).toEqual(OFF);
    expect(h.reads).toEqual([]);
    expect(calls).toEqual([]);
  });
  it("both switches off: everything off, no account and no wallet read", async () => {
    h.flags = { mentor: true };
    h.guard = guard({ tier: "pro" });
    expect(await get()).toEqual(OFF);
    expect(h.guardCalls).toBe(0);
    expect(calls).toEqual([]);
  });
  it("a refused session (banned, signed out elsewhere) is off", async () => {
    h.guard = { error: NextResponse.json({}, { status: 401 }) };
    expect(await get()).toEqual(OFF);
  });
  it("a failed read is off too, but as 503, so the browser neither keeps it nor drops what it shows", async () => {
    world({ fail: "ai_credit_lot" });
    const res = await GET(new NextRequest("http://localhost/api/ai-help/switches"));
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual(OFF);
  });
  it("Pro and admin: chat, without a wallet read", async () => {
    h.guard = guard({ tier: "pro" });
    expect(await get()).toEqual({ card: true, start: false, way: "chat" });
    h.guard = guard({ role: "admin" });
    h.flags = { mentor_start_v3: true, mentor: true };
    expect(await get()).toEqual({ card: false, start: true, way: "chat" });
    expect(calls).toEqual([]);
  });
  it("an unspent live lot: credits, in one read, and nothing is granted", async () => {
    world({ lots: [lot()] });
    expect((await get()).way).toBe("credits");
    expect(calls.map((c) => c.table)).toEqual(["ai_credit_lot"]);
  });
  it("a spent lot, a clawed back rest or the facts only taste is no way to an explanation", async () => {
    vi.stubEnv("MENTOR_WELCOME_ENABLED", "");
    world({ lots: [lot({ spent_micro: 500_000 }), lot({ spent_micro: 100_000, clawed_back_micro: 400_000 }), lot({ source: "free_taste" })] });
    expect((await get()).way).toBe("none");
  });
  it("a rest under the bar of a new message is no way either (spending always ends there), over several lots it counts together", async () => {
    vi.stubEnv("MENTOR_WELCOME_ENABLED", "");
    world({ lots: [lot({ spent_micro: 480_000 })] });
    expect((await get()).way).toBe("none");
    world({ lots: [lot({ spent_micro: 479_000 })] });
    expect((await get()).way).toBe("credits");
    world({ lots: [lot({ spent_micro: 485_000 }), lot({ spent_micro: 490_000 })] });
    expect((await get()).way).toBe("credits");
    world({ lots: [lot({ spent_micro: 485_000 }), lot({ source: "free_taste" })] });
    expect((await get()).way).toBe("none");
  });
  it("without the bar (it cannot be computed) anything left counts, as on the mentor page", async () => {
    vi.stubEnv("MENTOR_WELCOME_ENABLED", "");
    world({ lots: [lot({ spent_micro: 499_000 })] });
    for (const bar of [null, new Error("facts")]) { h.admit = bar; expect((await get()).way).toBe("credits"); }
  });
  it("newcomers: verified account or ten answered questions would get the welcome lot now", async () => {
    world({ user: { email_verified_at: at(-1) } });
    expect((await get()).way).toBe("credits");
    world({ answered: 10 });
    expect((await get()).way).toBe("credits");
    expect(calls.every((c) => c.op === "select" && !c.table.startsWith("rpc:"))).toBe(true);
  });
  it("newcomers who only need to confirm the mail: confirm", async () => {
    world({ answered: 9 });
    expect((await get()).way).toBe("confirm");
  });
  it("confirm only while the confirmation line can be shown (step on, account young, a mail address)", async () => {
    vi.stubEnv("EMAIL_CONFIRM_ENABLED", "");
    expect((await get()).way).toBe("none");
    vi.stubEnv("EMAIL_CONFIRM_ENABLED", "true");
    h.guard = guard({ profile: { createdAt: at(-8) } });
    expect((await get()).way).toBe("none");
    h.guard = guard();
    world({ user: { email: null } });
    expect((await get()).way).toBe("none");
  });
  it("no welcome lot is promised when it was given before, the monthly room is used up or the hook is off", async () => {
    world({ welcomeLot: true, user: { email_verified_at: at(-1) } });
    expect((await get()).way).toBe("none");
    vi.stubEnv("MENTOR_WELCOME_MONTHLY_CAP", "2");
    world({ monthLots: 2, user: { email_verified_at: at(-1) } });
    expect((await get()).way).toBe("none");
    // Asking is not granting: only the granting path warns that the month is used up.
    expect(h.welcomeWarnings).toBe(0);
    vi.stubEnv("MENTOR_WELCOME_MONTHLY_CAP", "");
    vi.stubEnv("MENTOR_WELCOME_ENABLED", "");
    world({ user: { email_verified_at: at(-1) } });
    expect((await get()).way).toBe("none");
  });
  it("the mentor must be open for this learner: masters, flag and access rule", async () => {
    world({ lots: [lot()] });
    vi.stubEnv("MENTOR_ENABLED", "");
    expect((await get()).way).toBe("none");
    vi.stubEnv("MENTOR_ENABLED", "true");
    h.flags = { ai_card_help: true };
    expect((await get()).way).toBe("none");
    h.flags = { ai_card_help: true, mentor: true };
    vi.stubEnv("MENTOR_ACCESS_SCOPE", "beta");
    expect((await get()).way).toBe("none");
    world({ lots: [lot()], allow: true });
    expect((await get()).way).toBe("credits");
  });
  it("house grants limited to the allowlist: no welcome lot for a scope admitted account", async () => {
    vi.stubEnv("MENTOR_HOUSE_GRANTS_SCOPE", "");
    world({ user: { email_verified_at: at(-1) } });
    expect((await get()).way).toBe("none");
    world({ user: { email_verified_at: at(-1) }, allow: true });
    expect((await get()).way).toBe("credits");
  });
});
