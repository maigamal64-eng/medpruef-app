/** a-home-lines-1224, spec section 7 unit 2: the queue order of spec 3.1, the events, the answer of /api/auth/me and the per-line memory. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { SURFACES, electSurfaces, type QueueContext, type SurfaceId } from "@/lib/announcements/queue";
import { isAllowedEvent, sanitizeEventData } from "@/lib/analytics-events";
import { HOME_LINE_HIDE_MS, countHomeLineOnce, hideHomeLine, isHomeLineHidden } from "@/lib/home-lines/seen";
import { createSafeStorage } from "@/lib/safe-storage";
import { createFakeSupabase, type FakeCall } from "../helpers/fake-supabase";

process.env.SESSION_SIGNING_SECRET ||= "home-lines-wiring-secret-0123456789abcdef";
const USER = "33333333-3333-4333-8333-333333333333";
const h = vi.hoisted(() => ({ calls: [] as FakeCall[] }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () => {
    const row = { id: USER, role: "user", tier: "free", tier_expires_at: null, is_banned: false, session_invalidated_at: null };
    const { sb, calls } = createFakeSupabase((c) => (c.table === "users" ? { data: row } : { data: c.single ? null : [] }));
    const push = calls.push.bind(calls);
    calls.push = (...items: FakeCall[]) => { h.calls.push(...items); return push(...items); };
    return sb;
  },
}));
const { signSession } = await import("@/lib/session");
const me = await import("@/app/api/auth/me/route");
const { createUserTierStore } = await import("@/lib/hooks/useUserTier");

const CTX: QueueContext = { onboardingOpen: false, firstSession: false, answeredTotal: 40, fieldFocused: false, msSincePointerDown: Infinity };
const elect = (candidates: SurfaceId[], ctx: Partial<QueueContext> = {}, shown = {}) =>
  electSurfaces(candidates, { ...CTX, ...ctx }, {}, shown, 0).inline;

describe("queue surface home_line", () => {
  it("has the values of spec 3.1", () => {
    const week = 7 * 86_400_000;
    expect(SURFACES.home_line).toEqual({ kind: "inline", priority: 2, laterMs: week, noInterestMs: week, marketing: true });
  });
  it.each(["checkout_stall", "checkout_resume", "first_steps", "home_cram", "renewal", "trial_end"] as SurfaceId[])("loses to %s", (id) => {
    expect(elect(["home_line", id])).toBe(id);
    expect(elect([id, "home_line"])).toBe(id);
  });
  it.each(["journey_cram", "renewal_off", "winback_note", "stp_deadline_card", "spt_next_track", "referral_card"] as SurfaceId[])("wins over %s", (id) => {
    expect(elect([id, "home_line"])).toBe("home_line");
  });
  it("is held in the sitting week, also when it was already on screen", () => {
    expect(elect(["home_line"], { marketingPaused: true })).toBeNull();
    expect(elect(["home_line"], { marketingPaused: true }, { inline: "home_line" })).toBeNull();
  });
  it("leaves the slot empty after it was hidden: no second card in the session", () => {
    expect(elect(["winback_note", "stp_deadline_card"], {}, { inline: "home_line" })).toBeNull();
  });
});

describe("events", () => {
  it("home_line_shown keeps line and variant only", () => {
    expect(isAllowedEvent("home_line_shown")).toBe(true);
    expect(sanitizeEventData("home_line_shown", { line: "h1", variant: "free", date: "x" })).toEqual({ line: "h1", variant: "free" });
  });
  it("the taps keep their line", () => {
    expect(sanitizeEventData("paywall_click", { target: "pricing", line: "g1" })).toEqual({ target: "pricing", line: "g1" });
    expect(sanitizeEventData("cta_click", { surface: "home_line", cta: "official", slot: "g2" })).toEqual({ surface: "home_line", cta: "official", slot: "g2" });
  });
});

describe("/api/auth/me home_lines", () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  const read = async () => {
    h.calls = [];
    const res = await me.GET(new NextRequest("https://medpruf.test/api/auth/me", { headers: { "x-session-token": signSession(USER) } }));
    expect(res.status).toBe(200);
    expect(h.calls.filter((c) => c.table === "users")).toHaveLength(1); // no extra users read
    return (await res.json()).user.home_lines;
  };
  it("is empty without env and with a stale read date", async () => {
    expect(await read()).toEqual([]);
    vi.stubEnv("HOME_LINE_G1_ENABLED", "true");
    expect(await read()).toEqual([]);
    vi.stubEnv("HOME_LINES_READ_ON", new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10));
    expect(await read()).toEqual([]);
  });
  it("lists the enabled ids after a fresh read", async () => {
    vi.stubEnv("HOME_LINE_G1_ENABLED", "true");
    vi.stubEnv("HOME_LINE_H3_ENABLED", "true");
    vi.stubEnv("HOME_LINE_H1_ENABLED", "on");
    vi.stubEnv("HOME_LINES_READ_ON", new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10));
    expect(await read()).toEqual(["g1", "h3"]);
  });
});

describe("useUserTier homeLines", () => {
  const snapshot = async (home_lines: unknown) => {
    const user = { id: USER, tier: "free", tier_expires_at: null, role: "user", email_status: null, language_code: "de", onboarding_completed_at: null, home_lines };
    const store = createUserTierStore({
      fetchMe: async () => new Response(JSON.stringify({ user }), { status: 200 }),
      readSession: () => ({ userId: USER }), setInterval: () => 1, clearInterval: () => undefined,
    });
    store.subscribe(() => undefined);
    expect(store.getSnapshot().homeLines).toEqual([]);
    await new Promise((r) => setTimeout(r, 0));
    return store.getSnapshot().homeLines;
  };
  it("keeps known ids only, empty by default", async () => {
    expect(await snapshot(["h3", "g1", "x9", 4])).toEqual(["g1", "h3"]);
    expect(await snapshot(undefined)).toEqual([]);
    expect(await snapshot("g1")).toEqual([]);
  });
});

const storage = () => {
  const map = new Map<string, string>();
  return Object.assign(createSafeStorage(() => ({ getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } }) as unknown as Storage), { map });
};
const blockedStorage = () => createSafeStorage(() => { throw new Error("blocked"); });

describe("home_line_shown is counted once per line and session", () => {
  it("one count per account and line", () => {
    const session = storage();
    expect(countHomeLineOnce(session, USER, "g1")).toBe(true);
    expect(countHomeLineOnce(session, USER, "g1")).toBe(false);
    expect(countHomeLineOnce(session, USER, "h1")).toBe(true);
    expect(countHomeLineOnce(session, "other", "g1")).toBe(true);
    expect(countHomeLineOnce(storage(), USER, "g1")).toBe(true); // a new session
  });
  it("storage blocked: once per visit", () => {
    const session = blockedStorage();
    expect(countHomeLineOnce(session, USER, "g1")).toBe(true);
    expect(countHomeLineOnce(session, USER, "g1")).toBe(false);
  });
});

describe("hiding lasts 7 days per account and line", () => {
  it("hides only this line of this account", () => {
    const store = storage();
    hideHomeLine(store, USER, "g1", 1_000);
    expect([...store.map.keys()]).toEqual([`medpruef_home_line_dismissed_v1:${USER}:g1`]);
    expect(isHomeLineHidden(store, USER, "g1", 1_000 + HOME_LINE_HIDE_MS - 1)).toBe(true);
    expect(isHomeLineHidden(store, USER, "g1", 1_000 + HOME_LINE_HIDE_MS)).toBe(false);
    expect(isHomeLineHidden(store, USER, "h1", 2_000)).toBe(false);
    expect(isHomeLineHidden(store, "other", "g1", 2_000)).toBe(false);
  });
  it("storage blocked: the line shows, and hiding lasts for the visit", () => {
    const store = blockedStorage();
    expect(isHomeLineHidden(store, USER, "g1", 0)).toBe(false);
    hideHomeLine(store, USER, "g1", 0);
    expect(isHomeLineHidden(store, USER, "g1", 1)).toBe(true);
    expect(isHomeLineHidden(blockedStorage(), USER, "g1", 1)).toBe(false); // the next visit
  });
});
