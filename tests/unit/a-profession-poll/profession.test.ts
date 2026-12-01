import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import {
  PROFESSION_KEY, PROFESSION_SENT_PREFIX, carryDue, loadProfession, loadSentMarker, parseProfession, saveProfession, saveSentMarker,
} from "@/lib/de-kp/profession";

const sent = vi.hoisted(() => ({ calls: [] as Array<[string, string]> }));
vi.mock("@/lib/tracker", () => ({ trackEvent: (type: string, data: { profession: string }) => sent.calls.push([type, data.profession]) }));
vi.mock("@/lib/funnel-events", () => ({ trackFunnelEvent: () => {} }));
const session = vi.hoisted(() => ({ user: null as { id: string } | null, token: null as string | null }));
vi.mock("@/lib/auth", () => ({ getStoredSession: () => (session.user ? { user: session.user } : null), getSessionToken: () => session.token }));
// The carry is effect only: run its effect inline so it can be called as a plain function.
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), useEffect: (fn: () => void) => { fn(); } }));

/** In-memory localStorage; flip `fail` to make every call throw (blocked storage). */
const mem = new Map<string, string>();
const box = { fail: false };
const fakeStorage = {
  getItem: (k: string) => { if (box.fail) throw new Error("blocked"); return mem.get(k) ?? null; },
  setItem: (k: string, v: string) => { if (box.fail) throw new Error("blocked"); mem.set(k, v); },
};
const localStorage = {
  getItem: (k: string) => fakeStorage.getItem(k),
  setItem: (k: string, v: string) => fakeStorage.setItem(k, v),
};

beforeEach(() => {
  mem.clear(); box.fail = false; sent.calls.length = 0; session.user = null; session.token = null;
  vi.stubGlobal("window", { localStorage });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("profession storage", () => {
  it("parses only the three words", () => {
    expect(parseProfession("dentist")).toBe("dentist");
    for (const bad of ["nurse", "", null, undefined, 3, {}, "Doctor"]) expect(parseProfession(bad)).toBeNull();
  });
  it("saves, loads and a new answer replaces the old one", () => {
    expect(saveProfession("doctor", "de")).toBe(true);
    expect(loadProfession()).toEqual({ v: 1, p: "doctor", lang: "de" });
    saveProfession("pharmacist", "en");
    expect(loadProfession()).toEqual({ v: 1, p: "pharmacist", lang: "en" });
  });
  it("reads junk, a wrong type or an unknown word as no answer", () => {
    for (const raw of ["not json", "{}", "null", '{"v":2,"p":"doctor","lang":"de"}', '{"v":1,"p":"nurse","lang":"de"}', '{"v":1,"p":3}', "[]"]) {
      mem.set(PROFESSION_KEY, raw);
      expect(loadProfession(), raw).toBeNull();
    }
  });
  it("never throws when storage throws on get and on set", () => {
    box.fail = true;
    expect(loadProfession()).toBeNull();
    expect(saveProfession("dentist", "de")).toBe(false);
    expect(loadSentMarker("u1")).toBeNull();
    expect(saveSentMarker("u1", "dentist")).toBe(false);
  });
  it("keys the sent marker per account with an encoded id", () => {
    saveSentMarker("a b/c", "dentist");
    expect(mem.get(`${PROFESSION_SENT_PREFIX}${encodeURIComponent("a b/c")}`)).toBe("dentist");
    expect(loadSentMarker("a b/c")).toBe("dentist");
    expect(loadSentMarker("other")).toBeNull();
  });
});

describe("carry logic", () => {
  const stored = (p: "doctor" | "dentist" | "pharmacist") => ({ v: 1 as const, p, lang: "de" });
  it("is due only for a signed account with a stored answer that differs from the marker", () => {
    expect(carryDue("u1", stored("dentist"), null)).toBe(true);
    expect(carryDue("u1", stored("dentist"), "dentist")).toBe(false);
    expect(carryDue("u1", stored("pharmacist"), "dentist")).toBe(true);
    expect(carryDue("guest_x", stored("dentist"), null)).toBe(false);
    expect(carryDue(null, stored("dentist"), null)).toBe(false);
    expect(carryDue("u1", null, null)).toBe(false);
  });
  async function mountCarry() {
    const { ProfessionCarry } = await import("@/components/de-kp/DeKpProfessionPoll");
    return ProfessionCarry({ lang: "de" });
  }
  it("signed in plus stored answer plus no marker sends exactly one signed event; the same answer again sends none; a changed answer sends one more", async () => {
    session.user = { id: "u1" }; session.token = "t";
    saveProfession("dentist", "de");
    expect(await mountCarry()).toBeNull();
    expect(sent.calls).toEqual([["de_kp_profession", "dentist"]]);
    await mountCarry();
    expect(sent.calls).toHaveLength(1);
    saveProfession("pharmacist", "de");
    await mountCarry();
    expect(sent.calls).toEqual([["de_kp_profession", "dentist"], ["de_kp_profession", "pharmacist"]]);
  });
  it("sends nothing for signed out or a guest id", async () => {
    saveProfession("dentist", "de");
    await mountCarry();
    session.user = { id: "guest_1" }; session.token = "t";
    await mountCarry();
    expect(sent.calls).toEqual([]);
  });
  it("a failing marker write still sends once per mount and never throws", async () => {
    session.user = { id: "u1" }; session.token = "t";
    saveProfession("dentist", "de");
    const real = fakeStorage.setItem;
    fakeStorage.setItem = () => { throw new Error("blocked"); };
    await expect(mountCarry()).resolves.toBeNull();
    expect(sent.calls).toHaveLength(1);
    fakeStorage.setItem = real;
  });
});
