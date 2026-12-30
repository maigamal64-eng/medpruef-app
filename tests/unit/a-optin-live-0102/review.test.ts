import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emailKey, memoryDb, type Row } from "./memory-db";

// a-optin-live-0102: what the independent review found, one test per finding.
const h = vi.hoisted(() => ({ db: null as unknown, id: "u-0", send: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.db }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: h.id }), forgetGuardUser: () => {} }));
vi.mock("@/lib/email/zoho", () => ({ sendZohoEmail: h.send }));
vi.mock("@/lib/intercom/marketing-subscription", () => ({ mirrorMarketingConsent: async () => "off" }));
vi.mock("@/lib/pricing-v2/reverse-trial-server", () => ({ ensureReverseTrial: async () => ({ active: false }), forgetReverseTrialNo: () => {} }));
import { GET, PATCH } from "@/app/api/user/marketing-consent/route";
import { isMailSuppressed } from "@/lib/mail-suppression";
import { renderAccessEndingReminder } from "@/lib/email/access-ending-template";
import { marketingAllowedNow, offersInServiceMail } from "@/lib/marketing-consent/senders";
import { isHoldout, runDay1SittingAsk } from "@/lib/day1-ask/run";
import { confirmEmail, sendConfirmMail } from "@/lib/email-confirm/server";
import { EMAIL_CONFIRM_COPY } from "@/lib/email-confirm/copy";
import { confirmResultPage } from "@/lib/email-confirm/page-html";
import { signConfirmToken } from "@/lib/email-confirm/token";
import { confirmStudyConsent } from "@/lib/reminders/study-consent";
import { resultPage } from "@/lib/reminders/link-page";
import { signReminderToken } from "@/lib/reminders/tokens";

const MAIL = "learner@example.org";
const user = (over: Row = {}): Row => ({ id: h.id, email: MAIL, email_verified_at: "2026-12-01T00:00:00Z", email_status: "valid", marketing_opt_in: false, marketing_consent_at: null, marketing_consent_version: null, ...over });
const YES = { marketing_opt_in: true, marketing_consent_at: "2026-12-29T00:00:00Z", marketing_consent_version: "v" };
const NO = { marketing_opt_in: false, marketing_consent_at: "2026-12-29T00:00:00Z", marketing_consent_version: "v" };
const block = (over: Row = {}): Row => ({ id: "s-1", email_key: emailKey(MAIL), user_id: h.id, cause: "opt_out", scope: "marketing", source: "intercom:granular.unsubscribe", created_at: "2026-12-20T10:00:00Z", lifted_at: null, ...over });
let db: ReturnType<typeof memoryDb>;
const setup = (u: Row = user(), more: Record<string, Row[]> = {}, opts = {}) => { db = memoryDb({ users: [u], ...more }, opts); h.db = db.sb; };
const url = "http://unit.test/api/user/marketing-consent";
const patch = async (optIn: boolean) => (await PATCH(new NextRequest(url, { method: "PATCH", body: JSON.stringify({ optIn }) }))).json();
const get = async () => (await GET(new NextRequest(url))).json();
const wait = () => new Promise((r) => setTimeout(r, 5));

let n = 0;
beforeEach(() => {
  h.id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  h.send.mockReset(); h.send.mockResolvedValue({ ok: true });
  vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "true");
  vi.stubEnv("REMINDER_LINK_SIGNING_SECRET", "synthetic-reminder-test-secret-32bytes");
  vi.stubEnv("EMAIL_CONFIRM_ENABLED", "true");
});
afterEach(() => vi.unstubAllEnvs());

describe("H1: after a no, the access-ending mail carries no offer", () => {
  const mail = (lang: "de" | "en", offers?: boolean) => renderAccessEndingReminder({ firstName: "Mira", lang, accessEndsAtIso: "2027-01-20T00:00:00Z", qsAnswered: 4, accuracyPct: 70, streakDays: 1, now: new Date("2027-01-10T00:00:00Z"), winback: { credits: 50, days: 30 }, returningPrices: true, offers });
  for (const lang of ["de", "en"] as const) it(`${lang}: end date and saved progress stay; prices, plans, button and gift go`, () => {
    const short = mail(lang, false);
    expect(short.subject).toBe(mail(lang).subject);
    expect(short.htmlBody).toContain("2027");
    expect(short.htmlBody).not.toMatch(/€|EUR|<ul>|\/pricing|Credits|credits|Whop/);
    expect(mail(lang, true).htmlBody).toBe(mail(lang).htmlBody);
    expect(mail(lang).htmlBody).toMatch(/€/);
  });
  const offers = async (over: Row, opts = {}) => { setup(user(over), {}, opts); return offersInServiceMail(db.sb, h.id); };
  it("switch on: an offer only with the opt-in on a confirmed address", async () => {
    expect([await offers(YES), await offers(NO), await offers({}), await offers({ ...YES, email_verified_at: null })]).toEqual([true, false, false, false]);
    expect([await offers(YES, { missingConsentColumns: true }), await offers(YES, { failTable: "users" })]).toEqual([false, false]);
  });
  it("switch off: the mail as it is today, except after a stored no", async () => {
    vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "false");
    expect([await offers(YES), await offers(NO), await offers({})]).toEqual([true, false, true]);
    expect([await offers(NO, { missingConsentColumns: true }), await offers({}, { failTable: "users" })]).toEqual([true, false]);
  });
});

describe("H2: yes, then no, puts the Intercom block back", () => {
  it("blocked again with the same source; a new yes lifts it again", async () => {
    setup(user(), { mail_suppression: [block()] });
    await patch(true);
    expect(await isMailSuppressed(db.sb, MAIL, "marketing")).toBe(false);
    await wait(); await patch(false);
    expect(await isMailSuppressed(db.sb, MAIL, "marketing")).toBe(true);
    expect(db.tables.mail_suppression.at(-1)).toMatchObject({ cause: "opt_out", scope: "marketing", source: "intercom:granular.unsubscribe", created_by: "learner:app" });
    await wait(); await patch(true);
    expect(await isMailSuppressed(db.sb, MAIL, "marketing")).toBe(false);
  });
  it("a second no repairs a restore that failed the first time", async () => {
    setup(user(), { mail_suppression: [block()] });
    await patch(true); await wait();
    const rpc = db.sb.rpc;
    db.sb.rpc = async () => ({ data: null, error: { message: "boom" } });
    await patch(false);
    expect(await isMailSuppressed(db.sb, MAIL, "marketing")).toBe(false);
    db.sb.rpc = rpc;
    await patch(false);
    expect(await isMailSuppressed(db.sb, MAIL, "marketing")).toBe(true);
  });
  it("a no without an earlier Intercom block writes no block", async () => {
    setup(user(YES));
    await patch(false);
    expect(db.tables.mail_suppression).toEqual([]);
  });
});

describe("M1: the opt-in is read again right before each claim", () => {
  it("a withdrawal while the first mail goes out stops the second", async () => {
    const ids: string[] = [];
    for (let i = 900; ids.length < 2; i++) { const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`; if (!isHoldout(id)) ids.push(id); }
    const learner = (id: string, i: number): Row => ({ ...user(YES), id, email: `doc${i}@gmail.com`, password_hash: "x", language_code: "de", created_at: "2026-11-02T04:00:00Z", email_verified_at: "2026-11-02T05:00:00Z", exam_date: null, active_exam: null, role: "user", tier: "free", is_banned: false });
    db = memoryDb({ users: ids.map(learner) });
    h.send.mockImplementation(async () => { db.tables.users.forEach((u) => { u.marketing_opt_in = false; }); return { ok: true }; });
    const r = await runDay1SittingAsk(db.sb, { now: new Date("2026-11-03T10:00:00Z"), dryRun: false, recordEvent: async () => {}, send: h.send });
    expect(r.sent).toBe(1);
    expect(db.tables.processed_webhook_events).toHaveLength(1);
  });
  it("unreadable means no", async () => {
    setup(user(YES)); expect(await marketingAllowedNow(db.sb, h.id)).toBe(true);
    setup(user(YES), {}, { failTable: "users" }); expect(await marketingAllowedNow(db.sb, h.id)).toBeNull();
  });
});

describe("M3: Settings says when an address stays blocked", () => {
  it("in both answers of the route; never without a yes", async () => {
    setup(user(YES), { mail_suppression: [block({ source: "comms-log" })] });
    expect(await get()).toMatchObject({ optIn: true, blocked: true });
    setup(user(), { mail_suppression: [block({ cause: "manual", source: "track-a:never-marketing-1230" })] });
    expect(await get()).toMatchObject({ optIn: false, blocked: false });
    expect(await patch(true)).toMatchObject({ optIn: true, blocked: true });
    setup(user(), { mail_suppression: [block()] });
    expect(await patch(true)).toMatchObject({ optIn: true, blocked: false });
    setup(user(YES), {}, { failTable: "mail_suppression" });
    expect(await get()).toMatchObject({ optIn: true, blocked: null });
  });
});

describe("M5: the owner of the mailbox learns about the yes", () => {
  const news = (lang: "de" | "en") => EMAIL_CONFIRM_COPY[lang].mail.news;
  const sent = async (over: Row) => { setup(user({ email_verified_at: null, email_status: "unverified", ...over })); h.send.mockClear(); await sendConfirmMail(db.sb, { userId: h.id, email: MAIL, lang: "de", source: "register", trial: false }); return h.send.mock.calls[0][0].htmlBody as string; };
  it("the confirmation mail says it only with a stored yes and the switch on", async () => {
    expect(await sent(YES)).toContain(news("de"));
    expect(await sent({})).not.toContain(news("de"));
    vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "false");
    expect(await sent(YES)).not.toContain(news("de"));
  });
  it("before the migration the mail goes out without the sentence", async () => {
    setup(user(YES), {}, { missingConsentColumns: true });
    expect(await sendConfirmMail(db.sb, { userId: h.id, email: MAIL, lang: "en", source: "register", trial: false })).toBe("sent");
    expect(h.send.mock.calls[0][0].htmlBody).not.toContain(news("en"));
  });
  it("the page after the click says it too, and the click lifts no block", async () => {
    setup(user({ ...YES, email_verified_at: null, email_status: "unverified", role: "user", tier: "free", created_at: "2026-12-28T00:00:00Z" }), { mail_suppression: [block()] });
    const r = await confirmEmail(db.sb, signConfirmToken({ userId: h.id, email: MAIL }), { headers: new Headers() });
    expect(r).toMatchObject({ outcome: "confirmed", news: true });
    expect(db.tables.mail_suppression[0].lifted_at).toBeNull();
    expect(await confirmResultPage("de", "confirmed", false, true).text()).toContain(EMAIL_CONFIRM_COPY.de.page.news);
    expect(await confirmResultPage("de", "confirmed", false).text()).not.toContain(EMAIL_CONFIRM_COPY.de.page.news);
  });
});

describe("M6: a paused study reminder is named", () => {
  const pref = (over: Row = {}): Row => ({ id: "p-1", user_id: h.id, channel: "email", opt_in: true, pending_email: null, confirmation_token: null, ...over });
  it("the route says it only for a reminder that is on, without the opt-in, while the sender runs", async () => {
    vi.stubEnv("STUDY_NUDGE_ENABLED", "true");
    setup(user(), { study_nudge_prefs: [pref()] }); expect(await get()).toMatchObject({ reminderPaused: true });
    setup(user(YES), { study_nudge_prefs: [pref()] }); expect(await get()).toMatchObject({ reminderPaused: false });
    expect(await patch(false)).toMatchObject({ reminderPaused: true });
    setup(user({ ...YES, email_verified_at: null, email_status: "unverified" }), { study_nudge_prefs: [pref()] }); expect(await get()).toMatchObject({ optIn: true, reminderPaused: true });
    setup(user(), { study_nudge_prefs: [pref({ opt_in: false })] }); expect(await get()).toMatchObject({ reminderPaused: false });
    vi.stubEnv("STUDY_NUDGE_ENABLED", "false");
    setup(user(), { study_nudge_prefs: [pref()] }); expect(await get()).toMatchObject({ reminderPaused: false });
  });
  it("a confirmation link without the opt-in switches nothing on", async () => {
    const token = "[secret]";
    for (const [over, want, on] of [[{}, "paused", false], [YES, true, true]] as Array<[Row, boolean | "paused", boolean]>) {
      setup(user(over), { study_nudge_prefs: [pref({ opt_in: false, pending_email: MAIL, confirmation_token: token })] });
      expect(await confirmStudyConsent(db.sb, signReminderToken("study-confirm", token))).toBe(want);
      expect(db.tables.study_nudge_prefs[0].opt_in).toBe(on);
    }
    expect(await resultPage("de", "study", "paused").text()).toContain("Ihre Lernerinnerungen sind pausiert.");
  });
});
