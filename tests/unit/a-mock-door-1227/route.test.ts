import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const USER = "22222222-2222-4222-8222-222222222222";
const h = vi.hoisted(() => ({
  signed: true, flag: false, flagKeys: [] as string[], reads: [] as string[], filters: [] as unknown[][],
  guard: { userId: "22222222-2222-4222-8222-222222222222", role: "user", tier: "free", tierExpiresAt: null as string | null } as Record<string, unknown>,
  answers: 0, events: [] as Array<Record<string, unknown>>, fail: "" as string,
}));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/auth-guard", () => ({
  resolveOptionalUser: () => (h.signed ? USER : null),
  requireUser: async () => { h.reads.push("users"); return h.guard; },
}));
vi.mock("@/lib/admin/flags", () => ({ flag: async (key: string) => { h.flagKeys.push(key); return h.flag; } }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () => ({
    from: (table: string) => {
      h.reads.push(table);
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { h.filters.push([table, c, v]); return q; },
        in: (c: string, v: unknown) => { h.filters.push([table, c, v]); return q; },
        order: () => q,
        limit: async (n: number) => h.fail === table
          ? { data: null, error: { code: "XX000", message: "made up" } }
          : { data: table === "answer_history" ? Array.from({ length: Math.min(n, h.answers) }, (_, id) => ({ id })) : h.events, error: null },
      };
      return q;
    },
  }),
}));

import { GET } from "@/app/api/mock-door/route";
const get = async (bank = "kenntnispruefung") => { const r = await GET(new NextRequest(`https://medpruf.com/api/mock-door?bank=${bank}`)); return { status: r.status, body: await r.json() }; };

beforeEach(() => {
  h.signed = true; h.flag = true; h.flagKeys = []; h.reads = []; h.filters = []; h.answers = 0; h.events = []; h.fail = "";
  h.guard = { userId: USER, role: "user", tier: "free", tierExpiresAt: null };
});

describe("GET /api/mock-door", () => {
  it("switch absent: off, and no account, answer or event is read", async () => {
    h.flag = false; h.answers = 50;
    expect(await get()).toEqual({ status: 200, body: { state: "off" } });
    expect(h.flagKeys).toEqual(["mock_door"]);
    expect(h.reads).toEqual([]);
  });
  it("guest: off before the switch is read", async () => {
    h.signed = false;
    expect((await get()).body).toEqual({ state: "off" });
    expect(h.flagKeys).toEqual([]);
  });
  it("counts the account's saved answers in this bank: nine no, ten yes", async () => {
    h.answers = 9; expect((await get()).body).toEqual({ state: "count", saved: 9 });
    h.answers = 10; expect((await get()).body).toEqual({ state: "offer", shown: [] });
    expect(h.filters).toContainEqual(["answer_history", "user_id", USER]);
    expect(h.filters).toContainEqual(["answer_history", "questions.exam_type", "kenntnispruefung"]);
    expect(h.filters).toContainEqual(["user_events", "user_id", USER]);
  });
  it("payer, trial and staff: off, their answers are not read", async () => {
    h.answers = 50;
    const later = new Date(Date.now() + 86_400_000).toISOString();
    for (const g of [{ tier: "pro", tierExpiresAt: later }, { tier: "pro", tierExpiresAt: null }, { role: "admin" }, { tier: "admin" }]) {
      h.guard = { userId: USER, role: "user", tier: "free", tierExpiresAt: null, ...g }; h.reads = [];
      expect((await get()).body).toEqual({ state: "off" });
      expect(h.reads).toEqual(["users"]);
    }
  });
  it("closed or opened on any device: done", async () => {
    h.answers = 50; h.events = [{ event_type: "mock_door_close", event_data: { exam: "kenntnispruefung", place: "open_practice" } }];
    expect((await get()).body).toEqual({ state: "done" });
  });
  it("a count or an earlier close that cannot be read is an error, never an offer", async () => {
    h.answers = 50;
    for (const table of ["answer_history", "user_events"]) { h.fail = table; const r = await get(); expect(r.status).toBeGreaterThanOrEqual(500); expect(r.body.state).toBeUndefined(); }
  });
  it("a bank without a mock exam: off", async () => {
    h.answers = 50;
    for (const bank of ["pharma", "", "x"]) expect((await get(bank)).body).toEqual({ state: "off" });
  });
});
