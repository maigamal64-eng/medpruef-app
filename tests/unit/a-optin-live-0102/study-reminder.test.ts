import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { emailKey, memoryDb, type Row } from "./memory-db";

// a-optin-live-0102, ruling of 30 Dec 2026: the study reminder a learner
// switched on is its own consent, like the exam reminders. What they said
// about news and offers changes nothing here. Its own confirmed consent, the
// do-not-email list, a Stopp and the last check before the send all stay, and
// the reminder carries no offer, plan or price.
const LEARNER = "00000000-0000-4000-8000-0000000000e5";
const h = vi.hoisted(() => ({ db: null as unknown, send: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.db }));
vi.mock("@/lib/email/zoho", () => ({ sendZohoEmail: h.send }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: LEARNER }), forgetGuardUser: () => {} }));
vi.mock("@/lib/intercom/marketing-subscription", () => ({ mirrorMarketingConsent: async () => "off" }));
import { runStudyNudges } from "@/lib/reminders/study";
import { confirmStudyConsent } from "@/lib/reminders/study-consent";
import { readExamOptIn, startExamOptIn } from "@/lib/reminders/exam-optin";
import { signReminderToken } from "@/lib/reminders/tokens";
import { GET, POST } from "@/app/api/nudge/route";
import { PATCH } from "@/app/api/user/marketing-consent/route";
import { parseNudgeState } from "@/components/settings/study-nudge-state";
import { parseExamReminderView } from "@/lib/hooks/useExamReminder";
import { renderAccessEndingReminder } from "@/lib/email/access-ending-template";
import { renderReminderConfirmation } from "@/lib/email/reminder-confirm-template";
import { renderStudyNudge, renderStudyNudgeTelegram, studyNudgeHref } from "@/lib/email/study-nudge-template";

const MAIL = "doc@example.org";
// 18:00 UTC on 12 Oct 2026 = 20:00 Vienna.
const now = new Date("2026-10-12T18:00:00Z");
const DECIDED = { marketing_consent_at: "2026-10-01T00:00:00Z", marketing_consent_version: "v" };
/** Every answer a learner can have given about news by email. */
const NEWS: Array<[string, Row, object]> = [
  ["a yes to news", { marketing_opt_in: true, ...DECIDED }, {}],
  ["no decision about news", { marketing_opt_in: false, marketing_consent_at: null, marketing_consent_version: null }, {}],
  ["a no to news", { marketing_opt_in: false, ...DECIDED }, {}],
  ["an unconfirmed account address", { marketing_opt_in: false, marketing_consent_at: null, marketing_consent_version: null, email_verified_at: null, email_status: "unverified" }, {}],
  ["the consent column missing (before the migration)", {}, { missingConsentColumns: true }],
];
type Channel = "email" | "telegram";
const learner = (over: Row = {}): Row => ({ id: LEARNER, email: MAIL, email_verified_at: "2026-10-01T00:00:00Z", email_status: "valid", language_code: "de", active_exam: "kenntnispruefung", is_banned: false, role: "user", tier: "free", tier_expires_at: null, telegram_id: 4242, telegram_chat_id_confirmed: "2026-09-01T00:00:00Z", ...over });
const pref = (channel: Channel, over: Row = {}): Row => ({ id: "pref-1", user_id: LEARNER, channel, hour: 20, unsub_token: "00000000-0000-4000-8000-000000000001", last_sent: null, consent_email: channel === "email" ? MAIL : null, consent_telegram_id: channel === "telegram" ? 4242 : null, consent_confirmed_at: "2026-10-11T07:00:00Z", consent_version: 1, opt_in: true, ...over });
const listed = (cause: string, scope: string, source: string): Row => ({ id: "s-1", email_key: emailKey(MAIL), cause, scope, source, created_at: "2026-09-20T10:00:00Z", lifted_at: null });
const world = (channel: Channel, o: { user?: Row; pref?: Row; list?: Row[]; opts?: object } = {}) => memoryDb({
  users: [learner(o.user)], study_nudge_prefs: [pref(channel, o.pref)], study_nudge_sends: [], mail_suppression: o.list ?? [],
  user_gamification: [{ user_id: LEARNER, current_streak: 4, last_study_date: "2026-10-11" }],
}, o.opts);
type World = ReturnType<typeof world>;
const run = (db: World) => runStudyNudges(db.sb, now, false, { telegram: true });
const nothingWent = (db: World) => {
  expect(h.send).not.toHaveBeenCalled();
  expect(h.fetch).not.toHaveBeenCalled();
  expect(db.tables.study_nudge_sends).toEqual([]);
};
/** Something changes between the reservation and the send. */
const atReservation = (db: World, change: () => void) => {
  const from = db.sb.from;
  db.sb.from = (table: string) => {
    const q = from(table);
    if (table === "study_nudge_sends") { const insert = q.insert; q.insert = (row: Row) => { change(); return insert(row); }; }
    return q;
  };
  return db;
};

beforeEach(() => {
  h.send.mockReset(); h.send.mockResolvedValue({ ok: true });
  h.fetch.mockReset(); h.fetch.mockImplementation(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", h.fetch);
  vi.stubEnv("REMINDER_LINK_SIGNING_SECRET", "synthetic-reminder-test-secret-32bytes");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "customer-bot-token");
  vi.stubEnv("STUDY_NUDGE_ENABLED", "true"); vi.stubEnv("STUDY_NUDGE_TELEGRAM_ENABLED", "true");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("the answer about news changes nothing", () => {
  for (const [name, user, opts] of NEWS) {
    for (const channel of ["email", "telegram"] as const) it(`${channel}, ${name}: one reminder`, async () => {
      expect((await run(world(channel, { user, opts }))).sent).toBe(1);
      expect(channel === "email" ? h.send : h.fetch).toHaveBeenCalledTimes(1);
    });
    it(`${name}: the card shows the reminder, a new hour is saved, the confirmation link switches it on`, async () => {
      const db = world("email", { user, opts });
      h.db = db.sb;
      expect(await (await GET(new NextRequest("https://medpruf.com/api/nudge"))).json()).toMatchObject({ enabled: true, opt_in: true, channel: "email", hour: 20 });
      expect((await POST(new NextRequest("https://medpruf.com/api/nudge", { method: "POST", body: JSON.stringify({ opt_in: true, channel: "email", hour: 8 }) }))).status).toBe(200);
      expect(db.tables.study_nudge_prefs[0]).toMatchObject({ opt_in: true, hour: 8 });
      const token = randomUUID();
      const fresh = world("email", { user, opts, pref: { opt_in: false, consent_email: null, consent_confirmed_at: null, consent_version: null, pending_email: MAIL, confirmation_token: token } });
      expect(await confirmStudyConsent(fresh.sb, signReminderToken("study-confirm", token))).toBe(true);
      expect(fresh.tables.study_nudge_prefs[0]).toMatchObject({ opt_in: true, consent_email: MAIL });
    });
  }
});

describe("what still stops it, also after a yes to news", () => {
  const user = { marketing_opt_in: true, ...DECIDED };
  const cases: Array<[string, Channel, Parameters<typeof world>[1]]> = [
    ["switched off", "email", { pref: { opt_in: false } }],
    ["never confirmed", "email", { pref: { consent_confirmed_at: null } }],
    ["confirmed for another address", "email", { pref: { consent_email: "old@example.org" } }],
    ["a bounced address", "email", { user: { ...user, email_status: "bounced" } }],
    ["a Stopp by mail", "email", { list: [listed("manual", "marketing", "comms-log")] }],
    ["an unsubscribe at Intercom", "email", { list: [listed("opt_out", "marketing", "intercom:contact.unsubscribed")] }],
    ["a complaint", "email", { list: [listed("complaint", "all", "comms-log")] }],
    ["Telegram switched off", "telegram", { pref: { opt_in: false } }],
    ["another Telegram account", "telegram", { pref: { consent_telegram_id: 9 } }],
    ["a bot chat that was never started", "telegram", { user: { ...user, telegram_chat_id_confirmed: null } }],
  ];
  for (const [name, channel, o] of cases) it(name, async () => {
    const db = world(channel, { user, ...o });
    expect((await run(db)).sent).toBe(0);
    nothingWent(db);
  });
  it("an unreadable do-not-email list stops the run", async () => {
    const db = world("email", { user, opts: { failTable: "mail_suppression" } });
    await expect(run(db)).rejects.toThrow();
    nothingWent(db);
  });
  it("the last check: switched off, or a Stopp, between the reservation and the send", async () => {
    for (const change of [(db: World) => { db.tables.study_nudge_prefs[0].opt_in = false; }, (db: World) => { db.tables.mail_suppression.push(listed("manual", "marketing", "comms-log")); }]) {
      const db = world("email", { user });
      atReservation(db, () => change(db));
      expect((await run(db)).sent).toBe(0);
      nothingWent(db);
    }
  });
});

describe("Settings never says a reminder is on while the do-not-email list holds it", () => {
  const get = async (db: World) => { h.db = db.sb; return (await GET(new NextRequest("https://medpruf.com/api/nudge"))).json(); };
  it("the route says it for the account's address, whatever holds it, and stays quiet when nothing does", async () => {
    expect(await get(world("email"))).toMatchObject({ opt_in: true, mail_held: false });
    for (const row of [listed("manual", "marketing", "comms-log"), listed("opt_out", "marketing", "intercom:contact.unsubscribed"), listed("complaint", "all", "comms-log")]) {
      expect(await get(world("email", { list: [row] }))).toMatchObject({ opt_in: true, mail_held: true });
    }
    // Lifted rows hold nothing; an unreadable list hides neither the card nor its switch.
    expect(await get(world("email", { list: [{ ...listed("opt_out", "marketing", "intercom:contact.unsubscribed"), lifted_at: "2026-10-01T00:00:00Z" }] }))).toMatchObject({ mail_held: false });
    expect(await get(world("email", { opts: { failTable: "mail_suppression" } }))).toMatchObject({ enabled: true, opt_in: true, mail_held: false });
  });
  it("yes, then no to news with an older Intercom unsubscribe: what Settings says is what the sender does", async () => {
    vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "true");
    const db = world("email", { user: { marketing_opt_in: false, marketing_consent_at: null }, list: [listed("opt_out", "marketing", "intercom:contact.unsubscribed")] });
    const news = (optIn: boolean) => { h.db = db.sb; return PATCH(new NextRequest("https://medpruf.com/api/user/marketing-consent", { method: "PATCH", body: JSON.stringify({ optIn }) })); };
    const both = async () => { db.tables.study_nudge_sends = []; db.tables.study_nudge_prefs[0].last_sent = null; return [(await get(db)).mail_held, (await run(db)).sent]; };
    expect(await both()).toEqual([true, 0]);
    expect((await news(true)).status).toBe(200);
    expect(await both()).toEqual([false, 1]);
    await new Promise((r) => setTimeout(r, 5));
    expect((await news(false)).status).toBe(200);
    expect(await both()).toEqual([true, 0]);
  });
  it("the card reads it strictly", () => {
    const body = { enabled: true, opt_in: true, channel: "email", hour: 9 };
    expect(parseNudgeState({ ...body, mail_held: true })?.mail_held).toBe(true);
    expect([parseNudgeState(body)?.mail_held, parseNudgeState({ ...body, mail_held: "true" })?.mail_held]).toEqual([false, false]);
  });
  it("the exam deadline card too: its view names the hold in every answer, only while it holds", async () => {
    const seed = (list: Row[]) => memoryDb({ users: [learner()], mail_suppression: list, exam_reminders: [{ id: 1, user_id: LEARNER, email: MAIL, exam_type: "kenntnispruefung", confirmed: true, unsubscribed_at: null, consent_version: 1, consent_email: MAIL, confirmation_sent_at: null }] });
    expect(await readExamOptIn(seed([]).sb, LEARNER)).toEqual({ available: true, email: MAIL, exam: "kenntnispruefung", state: "confirmed" });
    const held = seed([listed("opt_out", "marketing", "intercom:contact.unsubscribed")]);
    expect(await readExamOptIn(held.sb, LEARNER)).toEqual({ available: true, email: MAIL, exam: "kenntnispruefung", state: "confirmed", held: true });
    expect(await startExamOptIn(held.sb, LEARNER)).toMatchObject({ ok: true, view: { state: "confirmed", held: true } });
    // Off: nothing to hold, and Home pays no read for it.
    held.tables.exam_reminders = [];
    held.calls.length = 0;
    expect(await readExamOptIn(held.sb, LEARNER)).toEqual({ available: true, email: MAIL, exam: "kenntnispruefung", state: "off" });
    expect(held.calls.map((c) => c.table)).toEqual(["users", "exam_reminders"]);
    expect(parseExamReminderView({ available: true, email: MAIL, exam: "kenntnispruefung", state: "confirmed", held: true })).toMatchObject({ held: true });
    expect(parseExamReminderView({ available: true, email: MAIL, exam: "kenntnispruefung", state: "confirmed" })).toEqual({ email: MAIL, exam: "kenntnispruefung", state: "confirmed" });
  });
});

describe("the reminder carries no offer, plan or price", () => {
  const OFFER = /€|\bEUR\b|preis|price|pricing|tarif|\bplans?\b|\babo|subscription|angebot|\boffer|rabatt|discount|gutschein|voucher|geschenk|gift|gratis|kostenlos|\bfree\b|trial|testzugang|upgrade|freischalt|unlock|buchen|\bbook|kauf|\bbuy|whop|credits|verlänger|extend|renew/i;
  const noOffer = (text: string) => { expect(text).not.toMatch(OFFER); expect(text, "the plan, not \"pro Tag\"").not.toMatch(/\bPro\b/); };
  const unsub = "https://medpruf.com/api/nudge?unsub=signed";
  const visible = (html: string) => html.replace(/<\/(h1|p)>/g, "\n").replace(/<[^>]+>/g, "").trim();
  const links = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));
  const SHAPES = [{ due: 3, streak: 0 }, { due: 0, streak: 1 }, { due: 1, streak: 6 }];

  it("the pattern sees an offer where there is one", () => {
    for (const lang of ["de", "en"] as const) expect(visible(renderAccessEndingReminder({ firstName: null, lang, accessEndsAtIso: "2027-01-20T00:00:00Z", qsAnswered: 0, accuracyPct: 0, streakDays: 0, now }).htmlBody)).toMatch(OFFER);
  });
  for (const lang of ["de", "en"] as const) it(`${lang}: mail, Telegram message and confirmation mail`, () => {
    for (const shape of SHAPES) {
      const href = studyNudgeHref(shape.due, "kenntnispruefung");
      const content = { ...shape, lang, href, unsub };
      const mail = renderStudyNudge(content);
      noOffer(`${mail.subject}\n${visible(mail.htmlBody)}`);
      expect(links(mail.htmlBody)).toEqual([href, unsub]);
      const bot = renderStudyNudgeTelegram(content);
      noOffer([bot.text, ...bot.buttons.map((b) => b.text)].join("\n"));
      expect(bot.buttons.map((b) => b.url)).toEqual([href, unsub]);
    }
    const confirm = renderReminderConfirmation("study", lang, unsub);
    noOffer(`${confirm.subject}\n${visible(confirm.htmlBody)}`);
    expect(links(confirm.htmlBody)).toEqual([unsub]);
  });
  it("the button opens practice, never the plans", () => {
    for (const due of [0, 3, 40]) for (const bank of [null, "kenntnispruefung", "kmp_innsbruck", "pharma"]) expect(new URL(studyNudgeHref(due, bank)).pathname).toBe("/quiz");
  });
  it("the words read on 30 Dec 2026: a change needs a new read", () => {
    const mail = (lang: "de" | "en") => { const m = renderStudyNudge({ due: 3, streak: 6, lang, href: studyNudgeHref(3, null), unsub }); return [m.subject, ...visible(m.htmlBody).split("\n")]; };
    expect(mail("de")).toEqual([
      "MedPrüf: Heute fällig: 3",
      "Heute kurz üben?",
      "Heute fällig: 3 Wiederholungen in Ihrer Prüfungsbank.",
      "Ihre Lernserie steht bei 6 Tagen. Schon ein paar Fragen heute setzen sie fort.",
      "Wiederholung öffnen",
      "Sie erhalten diese Nachricht, weil Sie Lernerinnerungen in den MedPrüf-Einstellungen eingeschaltet haben. Höchstens eine Nachricht pro Tag, und nur wenn Sie heute noch nicht geübt haben.",
      "Lernerinnerungen abbestellen",
    ]);
    expect(mail("en")).toEqual([
      "MedPrüf: 3 due today",
      "A short session today?",
      "Due today: 3 reviews in your exam bank.",
      "Your study streak is at 6 days. A few questions today keep it going.",
      "Open review",
      "You receive this because you turned on study reminders in your MedPrüf settings. At most one message a day, and only when you have not practiced yet today.",
      "Unsubscribe from study reminders",
    ]);
  });
});
