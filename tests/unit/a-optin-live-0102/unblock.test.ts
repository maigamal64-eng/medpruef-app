import { beforeEach, describe, expect, it } from "vitest";
import { isMailSuppressed, recordSuppression } from "@/lib/mail-suppression";
import { mirrorMarketingConsent } from "@/lib/intercom/marketing-subscription";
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
    ["a complaint row that names Intercom as its source", { cause: "complaint", scope: "all", source: "intercom:contact.unsubscribed" }],
    ["a bounce row that names Intercom as its source", { cause: "hard_bounce", scope: "all", source: "intercom:contact.unsubscribed" }],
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

describe("a Stopp recorded while an Intercom unsubscribe is active", () => {
  // suppress_mail keeps one active opt_out row per address and returns the older
  // one, so without this step the Stopp would hide behind a row a yes may lift.
  const stopp = { email: MAIL, cause: "opt_out" as const, scope: "marketing" as const, source: "comms-log", actor: "track-a" };
  it("gets a row of its own, so a later yes lifts only the Intercom one", async () => {
    setup([row()]);
    const id = await recordSuppression(db.sb, stopp, { mirror: "skip" });
    expect(db.tables.mail_suppression.map((r) => [r.id, r.cause, r.source, r.scope])).toEqual([
      ["s-1", "opt_out", "intercom:contact.unsubscribed", "marketing"], [id, "manual", "comms-log", "marketing"],
    ]);
    db.tables.users[0].marketing_consent_at = "2099-01-01T00:00:00.000Z";
    expect(await liftIntercomUnsubscribe(db.sb, "u-1")).toBe("lifted");
    expect(await blocked()).toBe(true);
  });
  it("the other way round nothing moves: the Stopp stays, Intercom's echo adds nothing", async () => {
    setup([row({ source: "comms-log" })]);
    expect(await recordSuppression(db.sb, { ...stopp, source: "intercom:contact.unsubscribed" }, { mirror: "skip" })).toBe("s-1");
    expect(db.tables.mail_suppression).toHaveLength(1);
    expect(db.tables.mail_suppression[0].source).toBe("comms-log");
  });
  it("a list that cannot be read back fails loudly and leaves the address blocked", async () => {
    setup([row()], user(), { failTable: "mail_suppression" });
    await expect(recordSuppression(db.sb, stopp, { mirror: "skip" })).rejects.toThrow("Mail suppression write failed");
    expect(db.tables.mail_suppression[0].lifted_at).toBeNull();
  });
});

describe("a no made at Intercom and pulled back by the consent mirror", () => {
  const config = { base: "https://api.intercom.io", token: "tok-test", subscriptionId: "4242", attachAllowed: true };
  /** Intercom stand-in: the contact is subscribed, but opted out of our news type. Any other call fails the test. */
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = `${init?.method ?? "GET"} ${new URL(String(input)).pathname}`;
    if (call === "GET /contacts/find_by_external_id/u-1") return Response.json({ id: "c-9", external_id: "u-1", role: "user", unsubscribed_from_emails: false });
    if (call === "GET /contacts/c-9/subscriptions") return Response.json({ data: [{ id: "4242", consent_type: "opt_out" }] });
    throw new Error(`unscripted ${call}`);
  }) as typeof fetch;
  const reconcile = () => mirrorMarketingConsent(db.sb, "u-1", { config, fetchImpl, trigger: "reconcile" });
  it("puts the block back that the yes had lifted, with its own source", async () => {
    setup([row()]);
    expect(await liftIntercomUnsubscribe(db.sb, "u-1")).toBe("lifted");
    expect(await blocked()).toBe(false);
    expect(await reconcile()).toBe("withdrawn_at_intercom");
    expect(db.tables.users[0].marketing_opt_in).toBe(false);
    expect(await blocked()).toBe(true);
    expect(db.tables.mail_suppression.at(-1)).toMatchObject({ cause: "opt_out", scope: "marketing", source: "intercom:contact.unsubscribed", lifted_at: null });
  });
  it("without an earlier block it writes none", async () => {
    expect(await reconcile()).toBe("withdrawn_at_intercom");
    expect(db.tables.users[0].marketing_opt_in).toBe(false);
    expect(db.tables.mail_suppression).toEqual([]);
  });
});
