import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emailKey, memoryDb, type Row } from "./memory-db";

// a-optin-live-0102: the one Home question for a learner who never decided.
const h = vi.hoisted(() => ({ db: null as unknown, signedIn: true }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.db }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => (h.signedIn ? { userId: USER } : { error: new Response("{}", { status: 401 }) }) }));
import { ASK_CLOSED_EVENT, ASK_SHOWN_EVENT, askHistory, type AskEvent } from "@/lib/marketing-consent/ask";
import { MARKETING_CONSENT_VERSION, marketingConsentCopy } from "@/lib/marketing-consent/copy";
import { SURFACES, electSurfaces, type QueueContext } from "@/lib/announcements/queue";
import { GET, POST } from "@/app/api/user/marketing-consent/ask/route";

const USER = "00000000-0000-4000-8000-0000000000a7";
const MAIL = "learner@example.org";
const T0 = Date.parse("2027-01-04T10:00:00.000Z");
const day = (n: number) => new Date(T0 + n * 86_400_000);
const shown = (n: number): AskEvent => ({ event_type: ASK_SHOWN_EVENT, created_at: day(n).toISOString() });
const closed = (n: number): AskEvent => ({ event_type: ASK_CLOSED_EVENT, created_at: day(n).toISOString() });

describe("how often", () => {
  const at = (events: AskEvent[], n: number) => askHistory(events, day(n));
  it("never shown: may start", () => expect(at([], 0)).toBe("start"));
  it("shown and not closed: the same showing goes on, for a week at most", () => {
    expect(at([shown(0)], 0.1)).toBe("running");
    expect(at([shown(0)], 6.9)).toBe("running");
    expect(at([shown(0)], 7.1)).toBe("rest");
  });
  it("closed: 30 days of rest, then the second and last showing", () => {
    const one = [shown(0), closed(1)];
    expect(at(one, 1.1)).toBe("rest");
    expect(at(one, 30.9)).toBe("rest");
    expect(at(one, 31.1)).toBe("start");
    expect(at([...one, shown(32)], 33)).toBe("running");
    expect(at([...one, shown(32), closed(33)], 34)).toBe("done");
    expect(at([...one, shown(32), closed(33)], 4000)).toBe("done");
  });
  it("never answered and never closed ends the same way", () => {
    expect(at([shown(0)], 36.9)).toBe("rest");
    expect(at([shown(0)], 37.1)).toBe("start");
    expect(at([shown(0), shown(40)], 47.1)).toBe("done");
  });
  it("two tabs or devices in the same week are one showing; order of the rows does not matter", () => {
    expect(at([shown(2), shown(0)], 3)).toBe("running");
    expect(at([closed(3), shown(2), shown(0)], 34)).toBe("start");
  });
  it("an unreadable time counts as shown now (fewer questions, never more)", () => {
    expect(at([{ event_type: ASK_SHOWN_EVENT, created_at: "x" }, { event_type: ASK_SHOWN_EVENT, created_at: "y" }], 0)).toBe("done");
  });
});

const user = (over: Row = {}): Row => ({ id: USER, email: MAIL, email_verified_at: "2026-12-01T00:00:00Z", email_status: "valid", marketing_opt_in: false, marketing_consent_at: null, marketing_consent_version: null, ...over });
let db: ReturnType<typeof memoryDb>;
const setup = (o: { user?: Row; answered?: number | null; events?: AskEvent[]; block?: Row } = {}, opts = {}) => {
  db = memoryDb({
    users: [o.user ?? user()],
    user_gamification: o.answered === null ? [] : [{ user_id: USER, total_questions_answered: o.answered ?? 10 }],
    user_events: (o.events ?? []).map((e) => ({ user_id: USER, ...e })),
    mail_suppression: o.block ? [{ id: "s-1", lifted_at: null, ...o.block }] : [],
  }, { now: () => new Date(), ...opts });
  h.db = db.sb;
};
const url = "http://unit.test/api/user/marketing-consent/ask";
const get = async () => (await GET(new NextRequest(url))).json();
const post = (body: unknown) => POST(new NextRequest(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const types = () => db.tables.user_events.map((e) => e.event_type);

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(day(0)); h.signedIn = true; setup(); vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "true"); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("GET: who is asked", () => {
  it("a learner with 10 answers who never decided; the address is never returned", async () => {
    const body = await get();
    expect(body).toEqual({ ask: true });
  });
  const no: Array<[string, Parameters<typeof setup>[0], object?]> = [
    ["fewer than 10 answers", { answered: 9 }],
    ["no answers row", { answered: null }],
    ["said yes", { user: user({ marketing_opt_in: true, marketing_consent_at: "2027-01-01T00:00:00Z" }) }],
    ["said no", { user: user({ marketing_consent_at: "2027-01-01T00:00:00Z" }) }],
    ["no address", { user: user({ email: null }) }],
    ["an address nobody confirmed (the yes could never be used)", { user: user({ email_verified_at: null, email_status: "unverified" }) }],
    ["bounced address", { user: user({ email_status: "bounced" }) }],
    ["a Stopp by mail", { block: { email_key: emailKey(MAIL), cause: "opt_out", scope: "marketing", source: "comms-log" } }],
    ["an Intercom unsubscribe", { block: { email_key: emailKey(MAIL), cause: "opt_out", scope: "marketing", source: "intercom:contact.unsubscribed" } }],
    ["a hand-set block on the account under an older address", { block: { email_key: "other", user_id: USER, cause: "manual", scope: "marketing", source: "track-a:never-marketing-1230" } }],
    ["closed yesterday", { events: [shown(-2), closed(-1)] }],
    ["shown twice already", { events: [shown(-90), closed(-89), shown(-50), closed(-49)] }],
    ["column missing (before the migration)", {}, { missingConsentColumns: true }],
    ["unreadable do-not-email list", {}, { failTable: "mail_suppression" }],
    ["unreadable history", {}, { failTable: "user_events" }],
    ["unreadable answers", {}, { failTable: "user_gamification" }],
  ];
  for (const [name, o, opts] of no) it(`not asked: ${name}`, async () => { setup(o, opts); expect(await get()).toEqual({ ask: false }); });
  it("switch off: nothing is read; signed out: 401", async () => {
    vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "false");
    expect(await get()).toEqual({ ask: false });
    expect((await post({ action: "shown" })).status).toBe(200);
    expect(db.calls).toEqual([]);
    vi.stubEnv("NEXT_PUBLIC_MARKETING_CONSENT_ENABLED", "true");
    h.signedIn = false;
    expect((await GET(new NextRequest(url))).status).toBe(401);
  });
});

describe("POST: shown and closed", () => {
  it("shown is stored once per showing and re-checks who is asked", async () => {
    expect(await (await post({ action: "shown" })).json()).toEqual({ ask: true });
    expect(await (await post({ action: "shown" })).json()).toEqual({ ask: true });
    expect(types()).toEqual([ASK_SHOWN_EVENT]);
    expect(JSON.stringify(db.tables.user_events)).not.toContain("@");
    setup({ answered: 3 });
    expect(await (await post({ action: "shown" })).json()).toEqual({ ask: false });
    expect(types()).toEqual([]);
  });
  it("closed ends the running showing once, and is ignored without one", async () => {
    await post({ action: "closed" });
    expect(types()).toEqual([]);
    await post({ action: "shown" });
    vi.setSystemTime(day(0.01));
    await post({ action: "closed" });
    await post({ action: "closed" });
    expect(types()).toEqual([ASK_SHOWN_EVENT, ASK_CLOSED_EVENT]);
    expect(await get()).toEqual({ ask: false });
    vi.setSystemTime(day(31));
    expect(await get()).toMatchObject({ ask: true });
  });
  it("a showing that could not be stored is not shown; anything else is refused", async () => {
    setup({}, { failTable: "user_events" });
    expect(await (await post({ action: "shown" })).json()).toEqual({ ask: false });
    for (const action of ["yes", "", null, 1]) expect((await post({ action })).status).toBe(400);
  });
});

describe("the quiet card", () => {
  const ctx: QueueContext = { onboardingOpen: false, firstSession: false, answeredTotal: 40, fieldFocused: false, msSincePointerDown: 5000 };
  it("takes the Home slot only when nothing else wants it, and never in the sitting week or over onboarding", () => {
    const others = (Object.keys(SURFACES) as Array<keyof typeof SURFACES>).filter((id) => SURFACES[id].kind === "inline" && id !== "news_consent");
    for (const other of others) expect(electSurfaces(["news_consent", other], ctx, {}, {}, 0).inline).toBe(other);
    expect(electSurfaces(["news_consent"], ctx, {}, {}, 0).inline).toBe("news_consent");
    expect(electSurfaces(["news_consent"], { ...ctx, marketingPaused: true }, {}, {}, 0).inline).toBeNull();
    expect(electSurfaces(["news_consent"], { ...ctx, onboardingOpen: true }, {}, {}, 0).inline).toBeNull();
    expect(SURFACES.news_consent.laterMs).toBe(30 * 86_400_000);
  });
  it("the question itself is pinned: what a stored Home answer answered", () => {
    // Changing one of these lines needs a new MARKETING_CONSENT_VERSION and Lektor, like the consent text.
    for (const [l, line] of [["de", "Neuigkeiten und Angebote per E-Mail erhalten"], ["en", "Get news and offers by email"]]) expect(marketingConsentCopy(l).switchLabel).toBe(line);
    expect(MARKETING_CONSENT_VERSION).toBe("mc-2026-10-17.1");
  });
  it("has yes and no thanks in German and English, no dash, no push", () => {
    expect(marketingConsentCopy("de").ask).toEqual({ yes: "Ja", no: "Nein, danke", close: "Schließen" });
    expect(marketingConsentCopy("en").ask).toEqual({ yes: "Yes", no: "No, thanks", close: "Close" });
    expect(marketingConsentCopy("ar").ask.yes).toBe("Yes");
  });
});
