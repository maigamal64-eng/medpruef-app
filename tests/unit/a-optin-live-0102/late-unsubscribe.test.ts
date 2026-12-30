import { beforeEach, describe, expect, it, vi } from "vitest";
import { emailKey, memoryDb, type Row } from "./memory-db";

// a-optin-live-0102, P2-b: Intercom resends an unsubscribe for days. One that
// was made before the learner's yes in the app must not block them again; one
// made after it still does, and anything unclear blocks.
const h = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.db }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
import { handleUnsubscribeNotification } from "@/lib/intercom/unsubscribe-webhook";

const USER = "00000000-0000-4000-8000-0000000000c3";
const MAIL = "learner@example.org";
const YES = "2027-01-04T10:00:00.400Z";
const yesSec = Math.floor(Date.parse(YES) / 1000);
const user = (over: Row = {}): Row => ({ id: USER, email: MAIL, email_verified_at: "2026-12-01T00:00:00Z", email_status: "valid", marketing_opt_in: true, marketing_consent_at: YES, marketing_consent_version: "v", ...over });
const notification = (createdAt: number | null, email = MAIL) => ({
  type: "notification_event", id: `notif_${createdAt}_${email.split("@")[0]}`, topic: "contact.unsubscribed", created_at: createdAt,
  data: { item: { type: "contact", id: "c1", email, external_id: USER, unsubscribed_from_emails: true } },
});
let db: ReturnType<typeof memoryDb>;
const setup = (u: Row = user(), opts = {}) => { db = memoryDb({ users: [u] }, opts); h.db = db.sb; };
const rows = () => db.tables.mail_suppression;

beforeEach(() => setup());

describe("an unsubscribe made before the yes", () => {
  it("arrives late: no new block, the opt-in stays, the notification is done", async () => {
    expect(await handleUnsubscribeNotification(notification(yesSec - 3600))).toEqual({ status: 200, body: { ok: true, outcome: "older_than_opt_in" } });
    expect(rows()).toEqual([]);
    expect(db.tables.users[0].marketing_opt_in).toBe(true);
    expect(await handleUnsubscribeNotification(notification(yesSec - 3600))).toMatchObject({ body: { duplicate: true } });
  });
});

describe("still blocks", () => {
  const blockedWith = async (n: unknown) => { expect((await handleUnsubscribeNotification(n)).body.outcome).toBe("suppressed"); expect(rows()).toHaveLength(1); };
  it("made after the yes: blocked and the opt-in is withdrawn", async () => {
    await blockedWith(notification(yesSec + 60));
    expect(rows()[0]).toMatchObject({ email_key: emailKey(MAIL), scope: "marketing", source: "intercom:contact.unsubscribed" });
    expect(db.tables.users[0].marketing_opt_in).toBe(false);
  });
  it("made in the same second as the yes: unclear, so blocked and withdrawn", async () => {
    await blockedWith(notification(yesSec));
    expect(db.tables.users[0].marketing_opt_in).toBe(false);
  });
  it("without a time", async () => { await blockedWith(notification(null)); });
  it("a learner who said no, or never decided", async () => {
    for (const over of [{ marketing_opt_in: false }, { marketing_opt_in: false, marketing_consent_at: null }]) { setup(user(over)); await blockedWith(notification(yesSec - 3600)); }
  });
  it("an address that is not the account's own", async () => { await blockedWith(notification(yesSec - 3600, "other@example.org")); });
  it("before the migration (no column)", async () => { setup(user(), { missingConsentColumns: true }); await blockedWith(notification(yesSec - 3600)); });
});
