import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { CANONICAL_EVENTS, FUNNEL_EVENTS, sanitizeEventData } from "@/lib/analytics-events";
import { createFakeSupabase } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({ db: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: mocks.db }));
import { POST as funnel } from "@/app/api/funnel-events/route";

const NAMES = ["de_kp_profession", "de_kp_profession_answer"] as const;
const send = (eventName: string, eventData: Record<string, unknown>, ip: string) =>
  funnel(new NextRequest("https://medpruf.com/api/funnel-events", {
    method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ sessionId: "s1", eventName, path: "/kenntnispruefung-deutschland", eventData }),
  }));

describe("profession events: sanitize", () => {
  it("are canonical with profession and lang only", () => {
    for (const n of NAMES) expect(CANONICAL_EVENTS[n]).toEqual(["profession", "lang"]);
  });
  for (const n of NAMES) {
    it(`${n}: keeps profession and lang, drops other keys, a word outside the enum and email-shaped input`, () => {
      expect(sanitizeEventData(n, { profession: "dentist", lang: "de", utm_source: "x", case: "y" })).toEqual({ profession: "dentist", lang: "de" });
      expect(sanitizeEventData(n, { profession: "nurse", lang: "de" })).toEqual({ lang: "de" });
      expect(sanitizeEventData(n, { profession: "Dentist" })).toEqual({});
      expect(sanitizeEventData(n, { profession: "user-0a322b44@example.com", lang: "en" })).toEqual({ lang: "en" });
      expect(sanitizeEventData(n, { profession: ["dentist"] })).toEqual({});
    });
  }
  it("the profession key stays out of every other event", () => {
    expect(sanitizeEventData("cta_click", { surface: "s", profession: "dentist" })).toEqual({ surface: "s" });
  });
  it("only the anonymous answer is a funnel event; the signed one can never be posted anonymously", () => {
    expect(FUNNEL_EVENTS).toContain("de_kp_profession_answer");
    expect(FUNNEL_EVENTS).not.toContain("de_kp_profession");
  });
});

describe("profession events: /api/funnel-events", () => {
  beforeEach(() => { process.env.DE_KP_ENABLED = "true"; });
  afterEach(() => { delete process.env.DE_KP_ENABLED; });
  const rows = (fake: ReturnType<typeof createFakeSupabase>) => fake.calls.filter((c) => c.table === "user_activity_log").map((c) => c.payload as { event_type: string; user_id: unknown; metadata: Record<string, unknown> });

  it("stores the anonymous answer with the enum word and lang, no user id", async () => {
    const fake = createFakeSupabase(() => ({ data: null }));
    mocks.db.mockReturnValue(fake.sb);
    await send("de_kp_profession_answer", { profession: "pharmacist", lang: "en", email: "user-db2cc4b8@example.com" }, "203.0.113.31");
    const r = rows(fake);
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe("funnel_de_kp_profession_answer");
    expect(r[0].user_id).toBeNull();
    expect(r[0].metadata).toMatchObject({ profession: "pharmacist" });
    expect(r[0].metadata).not.toHaveProperty("email");
  });
  it("drops a profession outside the enum", async () => {
    const fake = createFakeSupabase(() => ({ data: null }));
    mocks.db.mockReturnValue(fake.sb);
    await send("de_kp_profession_answer", { profession: "wizard", lang: "de" }, "203.0.113.32");
    expect(rows(fake)[0].metadata).not.toHaveProperty("profession");
  });
  it("rejects the signed event name on the anonymous endpoint", async () => {
    const fake = createFakeSupabase(() => ({ data: null }));
    mocks.db.mockReturnValue(fake.sb);
    await send("de_kp_profession", { profession: "dentist" }, "203.0.113.33");
    expect(rows(fake)).toHaveLength(0);
  });
  it("answers 204 and writes nothing while DE_KP_ENABLED is off", async () => {
    delete process.env.DE_KP_ENABLED;
    const fake = createFakeSupabase(() => ({ data: null }));
    mocks.db.mockReturnValue(fake.sb);
    const res = await send("de_kp_profession_answer", { profession: "dentist", lang: "de" }, "203.0.113.34");
    expect(res.status).toBe(204);
    expect(rows(fake)).toHaveLength(0);
  });
});
