import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emailKey, memoryDb, type Row } from "./memory-db";

// a-optin-live-0102: PATCH /api/user/marketing-consent from Settings and from
// the Home question, against rows that really change.
const h = vi.hoisted(() => ({ db: null as unknown, id: "u-0", mirror: vi.fn(async () => "off") }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.db }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: h.id, role: "user", tier: "free" }) }));
vi.mock("@/lib/intercom/marketing-subscription", () => ({ mirrorMarketingConsent: h.mirror }));
import { PATCH } from "@/app/api/user/marketing-consent/route";

const MAIL = "learner@example.org";
const user = (over: Row = {}): Row => ({ id: h.id, email: MAIL, email_verified_at: "2026-12-01T00:00:00Z", email_status: "valid", marketing_opt_in: false, marketing_consent_at: null, marketing_consent_version: null, ...over });
const block = (over: Row = {}): Row => ({ id: "s-1", email_key: emailKey(MAIL), user_id: h.id, cause: "opt_out", scope: "marketing", source: "intercom:contact.unsubscribed", created_at: "2026-12-20T10:00:00Z", lifted_at: null, ...over });
let db: ReturnType<typeof memoryDb>;
const setup = (u: Row = user(), rows: Row[] = [], opts = {}) => { db = memoryDb({ users: [u], mail_suppression: rows }, opts); h.db = db.sb; };
const patch = (body: unknown) => PATCH(new NextRequest("http://unit.test/api/user/marketing-consent", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const sources = () => db.tables.user_events.filter((e) => e.event_type === "marketing_consent_changed").map((e) => (e.event_data as { source: string }).source);

let n = 0;
// A fresh account per test: the route allows 10 changes in 10 minutes.
beforeEach(() => { h.id = `u-${++n}`; setup(); h.mirror.mockClear(); vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "true"); });
afterEach(() => vi.unstubAllEnvs());

describe("where the decision was made", () => {
  it("the Home card names itself, Settings stays the default", async () => {
    expect((await patch({ optIn: false, source: "home" })).status).toBe(200);
    expect(db.tables.users[0]).toMatchObject({ marketing_opt_in: false, marketing_consent_at: expect.any(String) });
    await patch({ optIn: true });
    expect(sources()).toEqual(["home", "settings"]);
  });
  it("any other place name is refused, nothing is stored", async () => {
    for (const source of ["register", "intercom", "admin", "", 1, null]) expect((await patch({ optIn: true, source })).status).toBe(400);
    expect(db.tables.users[0].marketing_consent_at).toBeNull();
  });
});

describe("a yes lifts the Intercom block in the same request", () => {
  it("from Settings and from Home", async () => {
    for (const source of ["settings", "home"]) {
      setup(user(), [block()]);
      expect((await patch({ optIn: true, source })).status).toBe(200);
      expect(db.tables.mail_suppression[0].lifted_at).not.toBeNull();
    }
  });
  it("a no lifts nothing and reads no list", async () => {
    setup(user({ marketing_opt_in: true, marketing_consent_at: "2026-12-21T10:00:00Z", marketing_consent_version: "v" }), [block()]);
    await patch({ optIn: false });
    expect(db.tables.mail_suppression[0].lifted_at).toBeNull();
    expect(db.calls.some((c) => c.table === "mail_suppression")).toBe(false);
  });
  it("a Stopp by mail stays, the yes is stored all the same", async () => {
    setup(user(), [block({ source: "comms-log" })]);
    expect(await (await patch({ optIn: true })).json()).toMatchObject({ optIn: true, changed: true });
    expect(db.tables.mail_suppression[0].lifted_at).toBeNull();
  });
  it("an unreadable list never fails the save", async () => {
    setup(user(), [block()], { failTable: "mail_suppression" });
    expect((await patch({ optIn: true })).status).toBe(200);
    expect(db.tables.users[0].marketing_opt_in).toBe(true);
  });
});
