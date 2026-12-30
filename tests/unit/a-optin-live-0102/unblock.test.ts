import { beforeEach, describe, expect, it } from "vitest";
import { isMailSuppressed } from "@/lib/mail-suppression";
import { liftIntercomUnsubscribe } from "@/lib/marketing-consent/unblock";
import { emailKey, memoryDb, type Row } from "./memory-db";

// a-optin-live-0102, P2-b: an explicit yes in the app lifts only the block an
// Intercom unsubscribe wrote before that yes. Everything else stays.
const MAIL = "learner@example.org";
const YES = "2027-01-04T10:00:00.000Z";
const BEFORE = "2026-12-20T10:00:00.000Z";
const user = (over: Row = {}): Row => ({
  id: "u-1", email: MAIL, email_verified_at: "2026-12-01T00:00:00Z", email_status: "valid",
  marketing_opt_in: true, marketing_consent_at: YES, marketing_consent_version: "v", ...over,
});
const row = (over: Row = {}): Row => ({
  id: "s-1", email_key: emailKey(MAIL), user_id: "u-1", cause: "opt_out", scope: "marketing",
  source: "intercom:contact.unsubscribed", created_by: "webhook:intercom", created_at: BEFORE, lifted_at: null, ...over,
});
let db: ReturnType<typeof memoryDb>;
const setup = (rows: Row[], u: Row = user(), opts = {}) => { db = memoryDb({ users: [u], mail_suppression: rows }, opts); return db; };
const blocked = () => isMailSuppressed(db.sb, MAIL, "marketing");

beforeEach(() => setup([]));

describe("lifted by an explicit yes", () => {
  for (const source of ["intercom:contact.unsubscribed", "intercom:granular.unsubscribe"]) {
    it(`${source}: marketing reaches the learner again; the row stays as history with who and why`, async () => {
      setup([row({ source })]);
      expect(await blocked()).toBe(true);
      expect(await liftIntercomUnsubscribe(db.sb, "u-1")).toBe("lifted");
      expect(await blocked()).toBe(false);
      expect(db.tables.mail_suppression).toHaveLength(1);
      expect(db.tables.mail_suppression[0]).toMatchObject({ lifted_by: "learner:app", lift_reason: expect.stringMatching(/yes in the app/) });
      expect(JSON.stringify(db.tables.mail_suppression[0])).not.toContain("@");
    });
  }
  it("nothing to lift: none", async () => {
    expect(await liftIntercomUnsubscribe(db.sb, "u-1")).toBe("none");
  });
});

describe("never lifted", () => {
  const kept: Array<[string, Row]> = [
    ["a Stopp by mail", { source: "comms-log", created_by: "track-a" }],
    ["a Stopp by mail that blocks everything", { source: "comms-log", scope: "all" }],
    ["a hand-set never marketing row", { source: "track-a:never-marketing-1230", created_by: "track-a" }],
    ["a hand-set manual row", { cause: "manual", source: "track-a:never-marketing-1230" }],
    ["a complaint", { cause: "complaint", scope: "all", source: "zoho-complaint" }],
    ["a bounce", { cause: "hard_bounce", scope: "all", source: "zoho-bounce" }],
    ["a complaint that came through Intercom", { cause: "complaint", scope: "all", source: "intercom:contact.unsubscribed" }],
    ["a bounce that came through Intercom", { cause: "hard_bounce", scope: "all", source: "intercom:contact.unsubscribed" }],
    ["an Intercom row somebody widened to every mail", { scope: "all" }],
    ["an unknown Intercom source", { source: "intercom:something.new" }],
    ["an Intercom unsubscribe after the yes", { created_at: "2027-01-05T10:00:00.000Z" }],
    ["another person's address", { email_key: emailKey("someone-else@example.org") }],
  ];
  for (const [name, over] of kept) {
    it(name, async () => {
      setup([row(over)]);
      expect(await liftIntercomUnsubscribe(db.sb, "u-1")).toBe("none");
      expect(db.tables.mail_suppression[0].lifted_at).toBeNull();
    });
  }
  it("a Stopp beside an Intercom row: only the Intercom row goes, the learner stays blocked", async () => {
    setup([row(), row({ id: "s-2", cause: "manual", source: "track-a:never-marketing-1230" })]);
    expect(await liftIntercomUnsubscribe(db.sb, "u-1")).toBe("lifted");
    expect(db.tables.mail_suppression.map((r) => r.lifted_at === null)).toEqual([false, true]);
    expect(await blocked()).toBe(true);
  });
  it("no yes on record, or an address nobody confirmed: nothing is read from the list", async () => {
    for (const over of [{ marketing_opt_in: false }, { email_verified_at: null }, { email_status: "unverified" }, { email_status: "bounced" }, { marketing_consent_at: null }]) {
      setup([row()], user(over));
      expect(await liftIntercomUnsubscribe(db.sb, "u-1")).toBe("not_allowed");
      expect(db.calls.some((c) => c.table !== "users")).toBe(false);
    }
  });
  it("a missing column, an unreadable list and a failed lift leave the block and say failed", async () => {
    for (const opts of [{ missingConsentColumns: true }, { failTable: "mail_suppression" }, { failRpc: "lift_mail_suppression" }]) {
      setup([row()], user(), opts);
      expect(await liftIntercomUnsubscribe(db.sb, "u-1")).toBe("failed");
      expect(db.tables.mail_suppression[0].lifted_at).toBeNull();
    }
  });
});
