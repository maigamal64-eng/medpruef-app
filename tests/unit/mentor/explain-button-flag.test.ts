// a-explain-button-u1-1214, R1 and R2 (SPEC section 3) and acceptance 1, server half: the flag is read
// on the server only, flag off answers { on: false } and only the boolean leaves the server.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { config } from "./core/helpers";

const STAFF = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const h = vi.hoisted(() => ({
  user: null as string | null,
  flags: {} as Record<string, boolean | Error>,
  reads: [] as Array<[string, string | undefined]>,
}));

vi.mock("@/lib/auth-guard", () => ({ resolveOptionalUser: () => h.user }));
vi.mock("@/lib/admin/flags", () => ({
  flag: async (key: string, userId?: string) => {
    h.reads.push([key, userId]);
    const v = h.flags[key];
    if (v instanceof Error) throw v;
    return v === true;
  },
}));

import { EXPLAIN_BUTTON_FLAG_KEY, explainButtonOn, explainButtonStaffIds } from "@/lib/mentor/explain-button-flag";
import { GET } from "@/app/api/mentor/explain-button/route";

const ON = config({ aiFeaturesEnabled: true, enabled: true });
const flagFn = (values: Record<string, boolean>) => async (key: string) => values[key] === true;

describe("explainButtonStaffIds", () => {
  it("reads only exact ids from the comma list; absent or empty is empty", () => {
    expect([...explainButtonStaffIds(undefined)]).toEqual([]);
    expect([...explainButtonStaffIds("")]).toEqual([]);
    expect([...explainButtonStaffIds(` ${STAFF.toUpperCase()} ,not-an-id,,${OTHER}x, ${OTHER}`)]).toEqual([STAFF, OTHER]);
  });
});

describe("explainButtonOn (R1)", () => {
  it("is off with no explain_button row and no staff list (acceptance 1)", async () => {
    expect(await explainButtonOn(STAFF, { config: ON, flag: flagFn({ mentor: true }), staffIds: undefined })).toBe(false);
    expect(await explainButtonOn(STAFF, { config: ON, flag: flagFn({ mentor: true }), staffIds: "" })).toBe(false);
  });

  it("is on for the DB flag or for an exact staff id", async () => {
    expect(EXPLAIN_BUTTON_FLAG_KEY).toBe("explain_button");
    expect(await explainButtonOn(OTHER, { config: ON, flag: flagFn({ mentor: true, explain_button: true }), staffIds: "" })).toBe(true);
    expect(await explainButtonOn(STAFF, { config: ON, flag: flagFn({ mentor: true }), staffIds: STAFF })).toBe(true);
    expect(await explainButtonOn(OTHER, { config: ON, flag: flagFn({ mentor: true }), staffIds: STAFF })).toBe(false);
  });

  it("is off whenever a mentor master is off, staff included", async () => {
    const all = flagFn({ mentor: true, explain_button: true });
    expect(await explainButtonOn(STAFF, { config: config({ aiFeaturesEnabled: false, enabled: true }), flag: all, staffIds: STAFF })).toBe(false);
    expect(await explainButtonOn(STAFF, { config: config({ aiFeaturesEnabled: true, enabled: false }), flag: all, staffIds: STAFF })).toBe(false);
    expect(await explainButtonOn(STAFF, { config: ON, flag: flagFn({ explain_button: true }), staffIds: STAFF })).toBe(false);
  });

  it("fails closed when a flag read throws", async () => {
    const throws = async () => { throw new Error("db down"); };
    expect(await explainButtonOn(STAFF, { config: ON, flag: throws, staffIds: STAFF })).toBe(false);
  });
});

describe("GET /api/mentor/explain-button (R2)", () => {
  beforeEach(() => {
    h.user = null;
    h.flags = { mentor: true };
    h.reads = [];
    vi.stubEnv("AI_FEATURES_ENABLED", "true");
    vi.stubEnv("MENTOR_ENABLED", "true");
    vi.stubEnv("EXPLAIN_BUTTON_STAFF_IDS", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  const get = () => GET(new NextRequest("http://localhost/api/mentor/explain-button"));

  it("answers { on: false } with no-store for a signed-out caller, without a flag read", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ on: false });
    expect(h.reads).toEqual([]);
  });

  it("answers { on: false } with the flag off (acceptance 1)", async () => {
    h.user = STAFF;
    expect(await (await get()).json()).toEqual({ on: false });
  });

  it("answers exactly { on: true } for a staff id: the list itself never leaves the server", async () => {
    vi.stubEnv("EXPLAIN_BUTTON_STAFF_IDS", `${STAFF},${OTHER}`);
    h.user = STAFF;
    const res = await get();
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ on: true });
    expect(text).not.toContain(OTHER);
    expect(text).not.toContain(STAFF);
  });

  it("answers { on: true } with the DB row on and { on: false } when the read fails", async () => {
    h.user = OTHER;
    h.flags = { mentor: true, explain_button: true };
    expect(await (await get()).json()).toEqual({ on: true });
    h.flags = { mentor: true, explain_button: new Error("db down") };
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ on: false });
  });

  it("the staff env is not a NEXT_PUBLIC name", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/mentor/explain-button-flag.ts", "utf8");
    expect(src).toContain("process.env.EXPLAIN_BUTTON_STAFF_IDS");
    expect(src).not.toMatch(/NEXT_PUBLIC_EXPLAIN/);
  });
});
