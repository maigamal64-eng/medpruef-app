import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { memoryDb, type Row } from "./memory-db";

// a-optin-live-0102, ruling of 6 Nov (marketing-senders-split-1106): the day-1
// sitting ask, the trial-end notice, the access-ended mail and the study nudge
// go only to a learner with a recorded opt-in on a proven address. Missing
// column (production before the migration) = nobody. A learner without the
// opt-in costs no claim, no event and no holdout slot, so a yes given later
// inside the window still counts.
const h = vi.hoisted(() => ({ db: null as unknown, send: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.db }));
vi.mock("@/lib/email/zoho", () => ({ sendZohoEmail: h.send }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: LEARNER }) }));
import { loadMarketingAllowed } from "@/lib/marketing-consent/senders";
import { isHoldout, runDay1SittingAsk } from "@/lib/day1-ask/run";
import { inHoldout } from "@/lib/trial-end-notice/rules";
import { runTrialEndNotices } from "@/lib/trial-end-notice/run";
import { runAccessEndedMails } from "@/lib/access-ended/run";
import { runStudyNudges } from "@/lib/reminders/study";
import { GET as nudgeGet, POST as nudgePost } from "@/app/api/nudge/route";

const LEARNER = "00000000-0000-4000-8000-0000000000e5";
const pick = (rule: (id: string) => boolean, want: boolean) => {
  for (let i = 0; ; i++) { const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`; if (rule(id) === want) return id; }
};
const YES = { marketing_opt_in: true, marketing_consent_at: "2026-10-01T00:00:00Z", marketing_consent_version: "v" };
const NO = { marketing_opt_in: false, marketing_consent_at: null, marketing_consent_version: null };
/** Every way a learner is not reachable for marketing. */
const NOT_ALLOWED: Array<[string, Row, object]> = [
  ["no opt-in on record", { ...NO }, {}],
  ["a stored no", { ...NO, marketing_consent_at: "2026-10-01T00:00:00Z" }, {}],
  ["an opt-in on a bounced address", { ...YES, email_status: "bounced" }, {}],
  ["the column missing (before the migration)", { ...YES }, { missingConsentColumns: true }],
];

const events: string[] = [];
const recordEvent = async (_u: string, type: string) => { events.push(type); };
beforeEach(() => {
  events.length = 0;
  h.send.mockReset(); h.send.mockResolvedValue({ ok: true });
  h.fetch.mockReset(); h.fetch.mockImplementation(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", h.fetch);
  vi.stubEnv("REMINDER_LINK_SIGNING_SECRET", "synthetic-reminder-test-secret-32bytes");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "customer-bot-token");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const claims = (db: ReturnType<typeof memoryDb>) => db.tables.processed_webhook_events;
const nothingHappened = (db: ReturnType<typeof memoryDb>) => {
  expect(h.send).not.toHaveBeenCalled();
  expect(h.fetch).not.toHaveBeenCalled();
  expect(claims(db)).toEqual([]);
  expect(events).toEqual([]);
};

describe("loadMarketingAllowed", () => {
  const proven = { email_verified_at: "2026-10-01T00:00:00Z", email_status: "valid" };
  it("returns only a stored true on a proven address, over more than one page", async () => {
    const users = Array.from({ length: 230 }, (_, i) => ({ id: `u-${i}`, ...proven, marketing_opt_in: i % 2 === 0 }));
    const db = memoryDb({ users: [...users, { id: "x", ...proven, email_verified_at: null, marketing_opt_in: true }] });
    const allowed = await loadMarketingAllowed(db.sb, [...users.map((u) => u.id), "x", "unknown"]);
    expect(allowed.size).toBe(115);
    expect(allowed.has("u-0") && !allowed.has("u-1") && !allowed.has("x") && !allowed.has("unknown")).toBe(true);
  });
  it("no ids: no read; missing column: nobody; any other read error throws", async () => {
    const db = memoryDb({});
    expect((await loadMarketingAllowed(db.sb, [])).size).toBe(0);
    expect(db.calls).toEqual([]);
    expect((await loadMarketingAllowed(memoryDb({ users: [{ id: "a", ...proven, ...YES }] }, { missingConsentColumns: true }).sb, ["a"])).size).toBe(0);
    await expect(loadMarketingAllowed(memoryDb({}, { failTable: "users" }).sb, ["a"])).rejects.toThrow(/marketing consent/);
  });
});

describe("day-1 sitting ask", () => {
  const now = new Date("2026-11-03T10:00:00Z");
  const learner = (over: Row = {}): Row => ({
    id: pick(isHoldout, false), email: "user-b18e711d@example.com", password_hash: "x", language_code: "de", created_at: "2026-11-02T04:00:00Z", exam_date: null,
    active_exam: "kenntnispruefung", role: "user", tier: "free", is_banned: false, email_status: "valid", email_verified_at: "2026-11-02T05:00:00Z", ...over,
  });
  const run = (db: ReturnType<typeof memoryDb>, dryRun = false) => runDay1SittingAsk(db.sb, { now, dryRun, recordEvent, send: h.send });
  it("with the opt-in: one mail", async () => {
    const db = memoryDb({ users: [learner(YES)] });
    expect((await run(db)).sent).toBe(1);
  });
  for (const [name, over, opts] of NOT_ALLOWED) it(`${name}: nothing, live and dry`, async () => {
    for (const dry of [true, false]) {
      const db = memoryDb({ users: [learner(over)] }, opts);
      const r = await run(db, dry);
      expect(r.sent + r.would_send + r.held).toBe(0);
      expect(r.counts.skip_no_opt_in).toBe(1);
      nothingHappened(db);
    }
  });
  it("a holdout or bounced learner without the opt-in spends no claim either", async () => {
    const db = memoryDb({ users: [learner({ ...NO, id: pick(isHoldout, true) })] });
    expect((await run(db)).held).toBe(0);
    nothingHappened(db);
  });
});

describe("trial-end notice", () => {
  const now = new Date("2026-11-01T10:00:00Z");
  const id = pick(inHoldout, false);
  const learner = (over: Row = {}): Row => ({
    id, email: "user-b18e711d@example.com", email_verified_at: "2026-10-30T00:00:00Z", email_status: "valid", first_name: "A", language_code: "de", role: "user", tier: "pro",
    tier_expires_at: "2026-11-02T04:00:00Z", is_banned: false, exam_date: null, active_exam: "kenntnispruefung", telegram_id: null, telegram_chat_id_confirmed: null, ...over,
  });
  const trials = (userId = id) => [{ user_id: userId, kind: "reverse", started_at: "2026-10-30T04:00:00Z", expires_at: "2026-11-02T04:00:00Z" }];
  const run = (db: ReturnType<typeof memoryDb>, telegramEnabled = false) => runTrialEndNotices(db.sb, { now, dryRun: false, recordEvent, send: h.send, telegramEnabled });
  it("with the opt-in: one mail", async () => {
    expect((await run(memoryDb({ users: [learner(YES)], trials: trials() }))).sent.email).toBe(1);
  });
  for (const [name, over, opts] of NOT_ALLOWED) it(`${name}: nothing`, async () => {
    const db = memoryDb({ users: [learner(over)], trials: trials() }, opts);
    expect((await run(db)).skipped).toEqual({ no_opt_in: 1 });
    nothingHappened(db);
  });
  it("Telegram: the opt-in is for emails, so an account without a confirmed address gets no bot message", async () => {
    const db = memoryDb({ users: [learner({ ...YES, email: null, email_verified_at: null, telegram_id: 12345, telegram_chat_id_confirmed: "x" })], trials: trials() });
    expect((await run(db, true)).skipped).toEqual({ no_opt_in: 1 });
    nothingHappened(db);
  });
  it("a holdout without the opt-in is not decided for good", async () => {
    const held = pick(inHoldout, true);
    const db = memoryDb({ users: [learner({ ...NO, id: held })], trials: trials(held) });
    expect((await run(db)).skipped).toEqual({ no_opt_in: 1 });
    nothingHappened(db);
  });
});

describe("access-ended mail", () => {
  const now = new Date("2026-10-22T07:05:00Z");
  const learner = (over: Row = {}): Row => ({ id: LEARNER, email: "user-b18e711d@example.com", email_verified_at: "2026-10-01T00:00:00Z", email_status: "valid", role: "user", tier: "free", tier_expires_at: null, is_banned: false, language_code: "de", exam_date: null, active_exam: "kmp_innsbruck", ...over });
  const paid = {
    subscriptions: [{ id: "p1", user_id: LEARNER, tier: "first_month_19", status: "expired", payment_provider: "whop", provider_payment_id: "pay_1", amount_cents: 1900, expires_at: "2026-10-21T06:58:04.250Z", created_at: "2026-09-21T06:58:04Z" }],
    payment_events: [{ payment_id: "pay_1", plan_id: "plan_redacted07253e20" }],
  };
  const run = (db: ReturnType<typeof memoryDb>) => runAccessEndedMails(db.sb, { now, dryRun: false, recordEvent, send: h.send });
  it("with the opt-in: one mail", async () => {
    expect((await run(memoryDb({ users: [learner(YES)], ...paid }))).sent).toBe(1);
  });
  for (const [name, over, opts] of NOT_ALLOWED) it(`${name}: nothing`, async () => {
    const db = memoryDb({ users: [learner(over)], ...paid }, opts);
    expect((await run(db)).skipped).toEqual({ no_opt_in: 1 });
    nothingHappened(db);
  });
});

describe("the second read right before the claim", () => {
  /** The first answer about the opt-in says yes; before the second one the learner has withdrawn. */
  const withdrawsAfterFirstRead = (db: ReturnType<typeof memoryDb>) => {
    const from = db.sb.from;
    let reads = 0;
    db.sb.from = (table: string) => {
      const q = from(table);
      const select = q.select;
      q.select = (c: string) => { if (table === "users" && /marketing_opt_in/.test(c) && ++reads === 2) db.tables.users[0].marketing_opt_in = false; return select(c); };
      return q;
    };
    return db;
  };
  it("access-ended mail", async () => {
    const db = withdrawsAfterFirstRead(memoryDb({
      users: [{ id: LEARNER, email: "user-b18e711d@example.com", email_verified_at: "2026-10-01T00:00:00Z", email_status: "valid", role: "user", tier: "free", tier_expires_at: null, is_banned: false, language_code: "de", exam_date: null, active_exam: "kmp_innsbruck", ...YES }],
      subscriptions: [{ id: "p1", user_id: LEARNER, tier: "first_month_19", status: "expired", payment_provider: "whop", provider_payment_id: "pay_1", amount_cents: 1900, expires_at: "2026-10-21T06:58:04.250Z", created_at: "2026-09-21T06:58:04Z" }],
      payment_events: [{ payment_id: "pay_1", plan_id: "plan_redacted07253e20" }],
    }));
    expect((await runAccessEndedMails(db.sb, { now: new Date("2026-10-22T07:05:00Z"), dryRun: false, recordEvent, send: h.send })).skipped).toEqual({ no_opt_in: 1 });
    nothingHappened(db);
  });
  it("trial-end notice", async () => {
    const id = pick(inHoldout, false);
    const db = withdrawsAfterFirstRead(memoryDb({
      users: [{ id, email: "user-b18e711d@example.com", email_verified_at: "2026-10-30T00:00:00Z", email_status: "valid", role: "user", tier: "pro", tier_expires_at: "2026-11-02T04:00:00Z", is_banned: false, exam_date: null, active_exam: "kenntnispruefung", telegram_id: null, telegram_chat_id_confirmed: null, ...YES }],
      trials: [{ user_id: id, kind: "reverse", started_at: "2026-10-30T04:00:00Z", expires_at: "2026-11-02T04:00:00Z" }],
    }));
    expect((await runTrialEndNotices(db.sb, { now: new Date("2026-11-01T10:00:00Z"), dryRun: false, recordEvent, send: h.send })).skipped).toEqual({ no_opt_in: 1 });
    nothingHappened(db);
  });
});

describe("study nudge", () => {
  // 18:00 UTC on 12 Oct 2026 = 20:00 Vienna.
  const now = new Date("2026-10-12T18:00:00Z");
  const learner = (over: Row = {}): Row => ({ id: LEARNER, email: "user-b18e711d@example.com", email_verified_at: "2026-10-01T00:00:00Z", email_status: "valid", language_code: "de", active_exam: "kenntnispruefung", is_banned: false, role: "user", tier: "free", tier_expires_at: null, telegram_id: 4242, telegram_chat_id_confirmed: "2026-09-01T00:00:00Z", ...over });
  const pref = (channel: "email" | "telegram"): Row => ({ id: "pref-1", user_id: LEARNER, channel, hour: 20, unsub_token: "00000000-0000-4000-8000-000000000001", last_sent: null, consent_email: channel === "email" ? "user-b18e711d@example.com" : null, consent_telegram_id: channel === "telegram" ? 4242 : null, consent_confirmed_at: "2026-10-11T07:00:00Z", consent_version: 1, opt_in: true });
  const world = (channel: "email" | "telegram", over: Row, opts = {}) => memoryDb({
    users: [learner(over)], study_nudge_prefs: [pref(channel)], study_nudge_sends: [], user_gamification: [{ user_id: LEARNER, current_streak: 4, last_study_date: "2026-10-11" }],
  }, opts);
  const run = (db: ReturnType<typeof memoryDb>, dry = false) => runStudyNudges(db.sb, now, dry, { telegram: true });
  for (const channel of ["email", "telegram"] as const) {
    it(`${channel}, with the opt-in: one message`, async () => {
      expect((await run(world(channel, YES))).sent).toBe(1);
    });
    for (const [name, over, opts] of NOT_ALLOWED) it(`${channel}, ${name}: nothing`, async () => {
      const db = world(channel, over, opts);
      expect((await run(db)).sent).toBe(0);
      nothingHappened(db);
      expect(db.tables.study_nudge_sends).toEqual([]);
    });
  }
  it("a withdrawal between the reservation and the send stops the message and drops the reservation", async () => {
    const db = world("email", YES);
    const from = db.sb.from;
    db.sb.from = (table: string) => {
      const q = from(table);
      if (table === "study_nudge_sends") { const insert = q.insert; q.insert = (row: Row) => { db.tables.users[0].marketing_opt_in = false; return insert(row); }; }
      return q;
    };
    expect((await run(db)).sent).toBe(0);
    expect(h.send).not.toHaveBeenCalled();
    expect(db.tables.study_nudge_sends).toEqual([]);
  });

  describe("no reminder is promised that would never be sent", () => {
    const get = async (db: ReturnType<typeof memoryDb>) => { h.db = db.sb; return (await nudgeGet(new NextRequest("https://medpruf.com/api/nudge"))).json(); };
    const post = (db: ReturnType<typeof memoryDb>, body: object) => { h.db = db.sb; return nudgePost(new NextRequest("https://medpruf.com/api/nudge", { method: "POST", body: JSON.stringify(body) })); };
    beforeEach(() => { vi.stubEnv("STUDY_NUDGE_ENABLED", "true"); vi.stubEnv("STUDY_NUDGE_TELEGRAM_ENABLED", "true"); });
    it("with the opt-in the card shows as before", async () => {
      expect(await get(world("email", YES))).toMatchObject({ enabled: true, opt_in: true, channel: "email", hour: 20 });
    });
    for (const [name, over, opts] of NOT_ALLOWED) it(`${name}: the card stays away and nothing new is accepted; switching off still works`, async () => {
      expect(await get(world("email", over, opts))).toMatchObject({ enabled: false, opt_in: null });
      const db = world("email", over, opts);
      expect((await post(db, { opt_in: true, channel: "telegram", hour: 8 })).status).toBe(409);
      expect(db.tables.study_nudge_prefs[0]).toMatchObject({ channel: "email", hour: 20 });
      expect((await post(db, { opt_in: false })).status).toBe(200);
      expect(db.tables.study_nudge_prefs[0].opt_in).toBe(false);
      expect(h.send).not.toHaveBeenCalled();
    });
  });
});
