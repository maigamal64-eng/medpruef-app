import { beforeEach, describe, expect, it, vi } from "vitest";
import { emailKey, memoryDb, type Row } from "./memory-db";

// a-optin-live-0102, P2-b: a yes on an address nobody confirmed lifts nothing;
// the confirmation link proves the mailbox and runs the same rule.
vi.mock("@/lib/pricing-v2/reverse-trial-server", () => ({ ensureReverseTrial: async () => ({ active: false }), forgetReverseTrialNo: () => {} }));
import { confirmEmail } from "@/lib/email-confirm/server";
import { signConfirmToken } from "@/lib/email-confirm/token";

const USER = "00000000-0000-4000-8000-0000000000d4";
const MAIL = "learner@example.org";
const NOW = new Date("2027-01-05T10:00:00.000Z");
const user = (over: Row = {}): Row => ({ id: USER, email: MAIL, email_verified_at: null, email_status: "unverified", telegram_id: null, created_at: "2027-01-01T00:00:00Z", role: "user", tier: "free", tier_expires_at: null, is_banned: false, marketing_opt_in: true, marketing_consent_at: "2027-01-04T10:00:00.000Z", ...over });
const block = (over: Row = {}): Row => ({ id: "s-1", email_key: emailKey(MAIL), cause: "opt_out", scope: "marketing", source: "intercom:contact.unsubscribed", created_at: "2026-12-20T10:00:00.000Z", lifted_at: null, ...over });
const confirm = (db: ReturnType<typeof memoryDb>) => confirmEmail(db.sb, signConfirmToken({ userId: USER, email: MAIL, now: NOW }), { headers: new Headers(), now: NOW });

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("REMINDER_LINK_SIGNING_SECRET", "synthetic-reminder-test-secret-32bytes");
  vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "true");
});

describe("confirming the address", () => {
  it("lifts the Intercom block a stored yes was waiting for", async () => {
    const db = memoryDb({ users: [user()], mail_suppression: [block()] });
    expect((await confirm(db)).outcome).toBe("confirmed");
    expect(db.tables.mail_suppression[0].lifted_at).not.toBeNull();
  });
  it("an account healed by a replayed link too", async () => {
    const db = memoryDb({ users: [user({ email_verified_at: "2027-01-02T00:00:00Z" })], mail_suppression: [block()] });
    expect((await confirm(db)).outcome).toBe("already");
    expect(db.tables.mail_suppression[0].lifted_at).not.toBeNull();
  });
  it("leaves every other block, and the block of a learner who never said yes", async () => {
    for (const [u, b] of [[user(), block({ source: "comms-log" })], [user({ marketing_opt_in: false }), block()]]) {
      const db = memoryDb({ users: [u], mail_suppression: [b] });
      expect((await confirm(db)).outcome).toBe("confirmed");
      expect(db.tables.mail_suppression[0].lifted_at).toBeNull();
    }
  });
  it("switch off: the list is not read", async () => {
    vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "false");
    const db = memoryDb({ users: [user()], mail_suppression: [block()] });
    expect((await confirm(db)).outcome).toBe("confirmed");
    expect(db.calls.some((c) => c.table === "mail_suppression")).toBe(false);
  });
  it("an unreadable list never fails the confirmation", async () => {
    const db = memoryDb({ users: [user()], mail_suppression: [block()] }, { failTable: "mail_suppression" });
    expect((await confirm(db)).outcome).toBe("confirmed");
  });
});
