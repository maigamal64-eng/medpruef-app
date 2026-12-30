import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { isMailSuppressed, liftSuppression, recordSuppression, type SuppressInput } from "@/lib/mail-suppression";
import { memoryDb } from "../a-optin-live-0102/memory-db";

// a-rel-0102-fix, LOW 1: a no in Settings puts back only the block that the
// learner's own yes lifted. Once a person has lifted a row of this address
// after that, a later no leaves the list as the person left it.
const h = vi.hoisted(() => ({ db: null as unknown, id: "" }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.db }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: h.id }) }));
vi.mock("@/lib/intercom/marketing-subscription", () => ({ mirrorMarketingConsent: async () => "off" }));
import { PATCH } from "@/app/api/user/marketing-consent/route";

const MAIL = "learner@example.org";
const INTERCOM: SuppressInput = { email: MAIL, cause: "opt_out", scope: "marketing", source: "intercom:contact.unsubscribed", actor: "webhook:intercom" };
let db: ReturnType<typeof memoryDb>;
let day = 0;
/** Every step happens on a day of its own. */
const next = () => vi.setSystemTime(Date.UTC(2026, 9, ++day, 9));
const listed = async (over: Partial<SuppressInput> = {}) => { next(); await recordSuppression(db.sb, { ...INTERCOM, ...over }, { mirror: "skip" }); };
const answer = async (optIn: boolean) => { next(); expect((await PATCH(new NextRequest("https://medpruf.com/api/user/marketing-consent", { method: "PATCH", body: JSON.stringify({ optIn }) }))).status).toBe(200); };
/** A person lifts every active row, as the card promises to a learner who writes to us. */
const personLifts = async () => {
  next();
  const active = db.tables.mail_suppression.filter((r) => r.lifted_at === null);
  expect(active.length).toBeGreaterThan(0);
  for (const r of active) expect(await liftSuppression(db.sb, String(r.id), "track-a", "learner wrote: wants the reminders")).toBe(true);
};
/** The study and the exam reminders ask the list exactly this. */
const remindersHeld = () => isMailSuppressed(db.sb, MAIL, "marketing");

let n = 0;
beforeEach(() => {
  h.id = `u-${++n}`; day = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "true");
  db = memoryDb({ users: [{ id: h.id, email: MAIL, email_verified_at: "2026-09-01T00:00:00Z", email_status: "valid", marketing_opt_in: false, marketing_consent_at: null, marketing_consent_version: null }] });
  h.db = db.sb;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("a no after a person lifted the block", () => {
  it("a new unsubscribe after the yes, lifted by a person: the no leaves the address free", async () => {
    await listed(); await answer(true); await listed(); await personLifts(); await answer(false);
    expect(await remindersHeld()).toBe(false);
    // The answer itself is stored: no news goes out.
    expect(db.tables.users[0].marketing_opt_in).toBe(false);
  });
  it("a Stopp by mail after the yes, lifted by a person", async () => {
    await listed(); await answer(true); await listed({ source: "comms-log", actor: "track-a" }); await personLifts(); await answer(false);
    expect(await remindersHeld()).toBe(false);
  });
  it("a row of another cause: a Stopp beside the Intercom row, a complaint, a bounce", async () => {
    for (const cause of ["manual", "complaint", "hard_bounce"] as const) {
      db.tables.mail_suppression.length = 0; db.tables.users[0].marketing_opt_in = false; day = 0;
      await listed(); await listed({ cause, source: "comms-log", actor: "track-a" });
      await answer(true); await personLifts(); await answer(false);
      expect(await remindersHeld(), cause).toBe(false);
    }
  });
  it("the block a no put back, lifted by a person: neither the next no nor a yes and a no bring it back", async () => {
    await listed(); await answer(true); await answer(false);
    expect(await remindersHeld()).toBe(true);
    await personLifts(); await answer(false);
    expect(await remindersHeld()).toBe(false);
    await answer(true); await answer(false);
    expect(await remindersHeld()).toBe(false);
  });
});

describe("the no still protects as before", () => {
  it("the block the yes itself lifted comes back, also when a person had lifted an older one", async () => {
    await listed(); await personLifts(); await listed(); await answer(true);
    expect(await remindersHeld()).toBe(false);
    await answer(false);
    expect(await remindersHeld()).toBe(true);
    expect(db.tables.mail_suppression.at(-1)).toMatchObject({ cause: "opt_out", scope: "marketing", source: "intercom:contact.unsubscribed", created_by: "learner:app", lifted_at: null });
  });
  it("a row that is still active beside it does not hide the lifted one", async () => {
    await listed(); await answer(true); await listed({ cause: "manual", source: "track-a:never-marketing-1230", actor: "track-a" }); await answer(false);
    expect(db.tables.mail_suppression.filter((r) => r.lifted_at === null).map((r) => r.source).sort()).toEqual(["intercom:contact.unsubscribed", "track-a:never-marketing-1230"]);
  });
});
