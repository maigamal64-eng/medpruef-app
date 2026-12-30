import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { emailKey, memoryDb, type Row } from "../a-optin-live-0102/memory-db";

// a-rel-0102-fix, MEDIUM 1: anyone can type someone else's address into an
// account, so no answer may tell that the do-not-email list holds it. Every
// answer is compared whole: status, headers and body, listed against unlisted.
const h = vi.hoisted(() => ({ db: null as unknown, id: "", send: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.db }));
vi.mock("@/lib/email/zoho", () => ({ sendZohoEmail: h.send }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: h.id, role: "user", tier: "free" }), resolveOptionalUser: () => h.id, forgetGuardUser: () => {} }));
vi.mock("@/lib/intercom/marketing-subscription", () => ({ mirrorMarketingConsent: async () => "off" }));
import * as nudge from "@/app/api/nudge/route";
import * as exam from "@/app/api/reminders/me/route";
import * as news from "@/app/api/user/marketing-consent/route";
import * as ask from "@/app/api/user/marketing-consent/ask/route";
import { subscribeExamReminder } from "@/lib/reminders/exam-consent";

const MAIL = "doc@example.org";
const NOW = new Date("2027-01-02T09:00:00Z");
const PROVEN = { email_verified_at: "2026-12-01T00:00:00Z", email_status: "valid" };
/** Every way an account can hold an address it has not proven. */
const UNPROVEN: Array<[string, Row]> = [
  ["just typed in", { email_verified_at: null, email_status: "unverified" }],
  ["marked valid without a confirmation", { email_verified_at: null, email_status: "valid" }],
  ["an account from before the status", { email_verified_at: null, email_status: null }],
];
const row = (cause: string, scope: string, source: string, over: Row = {}): Row => ({ id: `s-${cause}-${source}`, email_key: emailKey(MAIL), user_id: null, cause, scope, source, created_at: "2026-09-20T10:00:00Z", lifted_at: null, lifted_by: null, ...over });
const LIFTED = { lifted_at: "2026-10-01T10:00:00Z", lifted_by: "learner:app" };
/** Every kind of row the list can hold, and whether it also stops a confirmation mail. */
const LISTED: Array<[string, Row[], boolean]> = [
  ["an Intercom unsubscribe", [row("opt_out", "marketing", "intercom:contact.unsubscribed")], false],
  ["an Intercom unsubscribe from one topic", [row("opt_out", "marketing", "intercom:granular.unsubscribe")], false],
  ["a Stopp by mail", [row("opt_out", "marketing", "comms-log")], false],
  ["a Stopp to every mail", [row("opt_out", "all", "comms-log")], true],
  ["a hand-set marketing row", [row("manual", "marketing", "track-a:never-marketing-1230")], false],
  ["a hand-set row for every mail", [row("manual", "all", "admin")], true],
  ["a complaint", [row("complaint", "all", "zoho-complaint")], true],
  ["a bounce", [row("hard_bounce", "all", "zoho-bounce")], true],
  ["all of them", [row("opt_out", "marketing", "intercom:contact.unsubscribed"), row("manual", "all", "admin"), row("complaint", "all", "zoho-complaint"), row("hard_bounce", "all", "zoho-bounce")], true],
  ["a row an earlier yes lifted", [row("opt_out", "marketing", "intercom:contact.unsubscribed", LIFTED)], false],
];
/** What the account's own reminders look like before the first request. */
const examRow = (over: Row): Row => ({ id: 1, user_id: h.id, email: MAIL, exam_type: "kenntnispruefung", confirmed: false, unsubscribed_at: null, confirmation_token: "[secret]", consent_version: null, consent_email: null, consent_confirmed_at: null, confirmation_sent_at: null, ...over });
const EARLIER: Array<[string, () => Row[]]> = [
  ["no reminder yet", () => []],
  ["a link sent two hours ago", () => [examRow({ confirmation_sent_at: "2027-01-02T07:00:00Z" })]],
  ["a reminder from before the links, confirmed by nobody", () => [examRow({ confirmed: true })]],
];

let n = 0;
/** A fresh account and network address per world: the routes count requests for both. */
function world(user: Row, list: Row[], more: Record<string, () => Row[]> = {}, opts = {}) {
  h.id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const db = memoryDb({
    users: [{ id: h.id, email: MAIL, language_code: "de", active_exam: "kenntnispruefung", is_banned: false, telegram_id: null, marketing_opt_in: false, marketing_consent_at: null, marketing_consent_version: null, ...user }],
    user_gamification: [{ user_id: h.id, total_questions_answered: 40 }],
    study_nudge_prefs: [], exam_reminders: [], mail_suppression: list.map((r) => ({ ...r })),
    ...Object.fromEntries(Object.entries(more).map(([table, rows]) => [table, rows()])),
  }, opts);
  h.db = db.sb;
  h.send.mockClear();
}
const req = (path: string, method = "GET", body?: object) => new NextRequest(`https://medpruf.com${path}`, { method, headers: { "x-forwarded-for": `10.0.${n >> 8}.${n & 255}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
type Answer = { step: string; status: number; headers: [string, string][]; body: string };
/** Every answer an account can get about its address, in the order a learner could ask. */
async function everyAnswer(): Promise<Answer[]> {
  const study = "/api/nudge", exams = "/api/reminders/me", consent = "/api/user/marketing-consent";
  const steps: Array<[string, () => Promise<Response>]> = [
    ["study card, off", () => nudge.GET(req(study))],
    ["study card, switched on", () => nudge.POST(req(study, "POST", { opt_in: true, channel: "email", hour: 9 }))],
    ["study card, waiting for the link", () => nudge.GET(req(study))],
    ["study card, switched off again", () => nudge.POST(req(study, "POST", { opt_in: false, channel: "email", hour: 9 }))],
    ["exam card", () => exam.GET(req(exams))],
    ["exam card, switched on", () => exam.POST(req(exams, "POST"))],
    ["exam card, waiting for the link", () => exam.GET(req(exams))],
    ["exam card, link asked for again", () => exam.POST(req(exams, "POST"))],
    ["exam card, stopped", () => exam.DELETE(req(exams, "DELETE"))],
    ["exam card, after the stop", () => exam.GET(req(exams))],
    ["Home question", () => ask.GET(req(`${consent}/ask`))],
    ["news card", () => news.GET(req(consent))],
    ["news card, a yes", () => news.PATCH(req(consent, "PATCH", { optIn: true }))],
    ["news card, after the yes", () => news.GET(req(consent))],
    ["study card, after the yes", () => nudge.GET(req(study))],
    ["news card, a no", () => news.PATCH(req(consent, "PATCH", { optIn: false }))],
    ["news card, after the no", () => news.GET(req(consent))],
    ["news card, a yes from Home", () => news.PATCH(req(consent, "PATCH", { optIn: true, source: "home" }))],
    ["open form", () => subscribeExamReminder(req("/api/reminders", "POST", { email: MAIL, exam_type: "pharma", locale: "de" }))],
  ];
  const out: Answer[] = [];
  for (const [step, run] of steps) {
    const res = await run();
    out.push({ step, status: res.status, headers: [...res.headers].sort(), body: await res.text() });
  }
  return out;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW);
  h.send.mockReset(); h.send.mockResolvedValue({ ok: true });
  vi.stubEnv("REMINDER_LINK_SIGNING_SECRET", "synthetic-reminder-test-secret-32bytes");
  vi.stubEnv("STUDY_NUDGE_ENABLED", "true"); vi.stubEnv("EXAM_REMINDERS_ENABLED", "true");
  vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "true");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("an address the learner has not proven: listed and unlisted answer the same", () => {
  for (const [name, list, stopsConfirmation] of LISTED) for (const [how, user] of UNPROVEN) for (const [before, rows] of EARLIER) {
    it(`${name}; ${how}; ${before}`, async () => {
      world(user, [], { exam_reminders: rows });
      const unlisted = await everyAnswer();
      const mails = h.send.mock.calls.length;
      expect(unlisted.filter((a) => a.status !== 200)).toEqual([]);
      expect(mails).toBeGreaterThan(0);
      world(user, list, { exam_reminders: rows });
      expect(await everyAnswer()).toEqual(unlisted);
      // Only the answer changed: a row for every mail still stops the confirmation mail.
      expect(h.send).toHaveBeenCalledTimes(stopsConfirmation ? 0 : mails);
    });
  }
  it("while the list cannot be read, the answers do not depend on it either", async () => {
    const answers = (list: Row[]) => { world(UNPROVEN[0][1], list, {}, { failTable: "mail_suppression" }); return everyAnswer(); };
    expect(await answers(LISTED[6][1])).toEqual(await answers([]));
    expect(h.send).not.toHaveBeenCalled();
  });
  it("an address no sender can key says so, listed or not: that is about its spelling, not about the list", async () => {
    world({ ...UNPROVEN[0][1], email: "müller@example.org" }, []);
    expect(await (await exam.POST(req("/api/reminders/me", "POST"))).json()).toMatchObject({ state: "off", mail: "withheld" });
    expect(h.send).not.toHaveBeenCalled();
  });
});

describe("an address the learner has proven: the hold is still said", () => {
  const OPT_OUT = LISTED[0][1], COMPLAINT = LISTED[6][1];
  const said = async (user: Row, list: Row[], more: Record<string, () => Row[]> = {}) => {
    world(user, list, more);
    return { study: (await (await nudge.GET(req("/api/nudge"))).json()).mail_held, exam: (await (await exam.GET(req("/api/reminders/me"))).json()).held };
  };
  const byLink = { confirmed: true, consent_version: 1, consent_email: MAIL, consent_confirmed_at: "2026-11-01T00:00:00Z" };
  const studyByLink = () => [{ id: "p-1", user_id: h.id, opt_in: true, channel: "email", hour: 9, consent_email: MAIL, consent_confirmed_at: "2026-11-01T00:00:00Z", consent_version: 1 }];

  it("by the account's confirmation link: all three cards, and a withheld link", async () => {
    expect(await said(PROVEN, OPT_OUT, { exam_reminders: () => [examRow(byLink)] })).toEqual({ study: true, exam: true });
    expect(await said(PROVEN, [], { exam_reminders: () => [examRow(byLink)] })).toEqual({ study: false, exam: undefined });
    world(PROVEN, COMPLAINT);
    const answers = await everyAnswer();
    const body = (step: string) => JSON.parse(answers.find((a) => a.step === step)!.body);
    expect(body("exam card, switched on")).toMatchObject({ state: "off", mail: "withheld" });
    expect(body("news card, a yes")).toMatchObject({ optIn: true, blocked: true });
    expect(body("news card, after the yes")).toMatchObject({ addressProven: true, blocked: true });
    expect(h.send).not.toHaveBeenCalled();
  });
  it("by the link of the reminder itself, on an account that never confirmed its address", async () => {
    const [, unproven] = UNPROVEN[0];
    expect(await said(unproven, OPT_OUT, { exam_reminders: () => [examRow(byLink)] })).toEqual({ study: false, exam: true });
    expect(await said(unproven, OPT_OUT, { study_nudge_prefs: studyByLink })).toEqual({ study: true, exam: undefined });
    // That link proved another address, or the learner stopped the reminder since.
    expect(await said(unproven, OPT_OUT, { exam_reminders: () => [examRow({ ...byLink, consent_email: "old@example.org" })] })).toEqual({ study: false, exam: undefined });
    expect(await said(unproven, OPT_OUT, { study_nudge_prefs: () => [{ ...studyByLink()[0], opt_in: false }] })).toEqual({ study: false, exam: undefined });
  });
});
