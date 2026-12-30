import { describe, expect, it } from "vitest";
import { MARKETING_CONSENT_VERSION, setMarketingConsent } from "@/lib/marketing-consent";
import { memoryDb } from "./memory-db";

// a-optin-live-0102: a "no" is a stored decision (time and text version, one
// user_events row), kept in the existing columns: marketing_opt_in false with
// marketing_consent_at set. Never decided = marketing_consent_at empty.
const NOW = new Date("2027-01-04T10:00:00.000Z");
const user = (over: Record<string, unknown> = {}) => ({
  id: "u-1", email: "a@example.org", email_verified_at: "2026-12-01T00:00:00Z", email_status: "valid",
  marketing_opt_in: false, marketing_consent_at: null, marketing_consent_version: null, ...over,
});
const events = (db: ReturnType<typeof memoryDb>) => db.tables.user_events.map((e) => e.event_data);

describe("a no is a stored decision", () => {
  for (const source of ["home", "settings"] as const) {
    it(`first no from ${source}: time, version and one event`, async () => {
      const db = memoryDb({ users: [user()] });
      const r = await setMarketingConsent(db.sb, "u-1", false, source, NOW);
      expect(r).toEqual({ ok: true, changed: true, state: { optIn: false, consentAt: NOW.toISOString(), version: MARKETING_CONSENT_VERSION } });
      expect(db.tables.users[0]).toMatchObject({ marketing_opt_in: false, marketing_consent_at: NOW.toISOString(), marketing_consent_version: MARKETING_CONSENT_VERSION });
      expect(events(db)).toEqual([{ opt_in: false, version: MARKETING_CONSENT_VERSION, source, at: NOW.toISOString() }]);
    });
  }
  it("a second no keeps the first time and writes no second event", async () => {
    const db = memoryDb({ users: [user({ marketing_consent_at: "2026-12-30T08:00:00.000Z", marketing_consent_version: MARKETING_CONSENT_VERSION })] });
    const r = await setMarketingConsent(db.sb, "u-1", false, "home", NOW);
    expect(r).toMatchObject({ ok: true, changed: false, state: { optIn: false, consentAt: "2026-12-30T08:00:00.000Z" } });
    expect(events(db)).toEqual([]);
  });
  it("the register path and Intercom never store a first no (an unticked box is no decision)", async () => {
    for (const source of ["register", "intercom"] as const) {
      const db = memoryDb({ users: [user()] });
      expect(await setMarketingConsent(db.sb, "u-1", false, source, NOW)).toMatchObject({ ok: true, changed: false, state: { consentAt: null } });
      expect(db.tables.users[0].marketing_consent_at).toBeNull();
      expect(events(db)).toEqual([]);
    }
  });
  it("yes from Home, then a withdrawal in Settings: two events, the row keeps the latest", async () => {
    const db = memoryDb({ users: [user()] });
    await setMarketingConsent(db.sb, "u-1", true, "home", NOW);
    const later = new Date(NOW.getTime() + 60_000);
    expect(await setMarketingConsent(db.sb, "u-1", false, "settings", later)).toMatchObject({ changed: true, state: { optIn: false, consentAt: later.toISOString() } });
    expect(events(db).map((e) => [(e as { opt_in: boolean }).opt_in, (e as { source: string }).source])).toEqual([[true, "home"], [false, "settings"]]);
  });
  it("before the migration the write fails and nothing is claimed saved", async () => {
    const db = memoryDb({ users: [user()] }, { missingConsentColumns: true });
    expect(await setMarketingConsent(db.sb, "u-1", false, "home", NOW)).toEqual({ ok: false, reason: "db_error" });
    expect(events(db)).toEqual([]);
  });
});
