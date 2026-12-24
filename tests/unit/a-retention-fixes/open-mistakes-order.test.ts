/** Open mistakes review (?practiceMode=wrong&open=1) serves the oldest miss first. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall } from "../helpers/fake-supabase";

type Miss = { question_id: number; is_active: boolean; last_wrong_at: string; is_open: boolean };
const h = vi.hoisted(() => ({ misses: [] as unknown[], calls: [] as FakeCall[] }));
vi.mock("@/lib/auth-guard", () => ({ resolveOptionalUser: () => "11111111-1111-4111-8111-111111111111" }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () => createFakeSupabase((c) => {
    h.calls.push(c);
    if (c.table === "users") return { data: { id: "11111111-1111-4111-8111-111111111111", tier: "pro", role: "user", tier_expires_at: null } };
    if (c.table === "rpc:get_mistake_rows") {
      // Same contract as the SQL function: state filter, newest first, offset and a 200 cap.
      const p = c.payload as { p_state: string; p_offset: number; p_limit: number };
      const pool = (h.misses as Miss[]).filter((m) => (p.p_state === "open" ? m.is_open : true));
      const rows = pool
        .map((m) => ({ ...m, open_total: pool.length }))
        .sort((a, b) => (a.last_wrong_at < b.last_wrong_at ? 1 : a.last_wrong_at > b.last_wrong_at ? -1 : b.question_id - a.question_id))
        .slice(p.p_offset, p.p_offset + Math.min(p.p_limit, 200));
      return { data: rows };
    }
    if (c.table === "questions") {
      const ids = (c.filters.find((f) => f.kind === "in")?.value as number[]) ?? [];
      return { data: ids.map((id) => ({ id, topic: "HNO", exam_type: "kenntnispruefung", is_active: true, question: `Q${id}`, answer: "A", choices: [{ text: "A", correct: true }, { text: "B", correct: false }] })) };
    }
    return { data: [] };
  }).sb,
}));
import { GET } from "@/app/api/questions/route";

const miss = (id: number, at: string, open = true): Miss => ({ question_id: id, is_active: true, last_wrong_at: at, is_open: open });
const get = async (extra = "&limit=50") => {
  const res = await GET(new NextRequest(`https://x/api/questions?examSource=kenntnispruefung&practiceMode=wrong&open=1${extra}`));
  return { status: res.status, body: (await res.json()) as { id: number }[] };
};
beforeEach(() => { h.misses = []; h.calls = []; });

describe("open mistakes review order", () => {
  it("serves three open mistakes oldest first", async () => {
    h.misses = [miss(2, "2026-12-03T08:00:00Z"), miss(3, "2026-12-09T08:00:00Z"), miss(1, "2026-12-01T08:00:00Z")];
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.map((q) => q.id)).toEqual([1, 2, 3]);
  });
  it("breaks equal times by question id ascending", async () => {
    h.misses = [miss(9, "2026-12-01T08:00:00Z"), miss(4, "2026-12-01T08:00:00Z")];
    expect((await get()).body.map((q) => q.id)).toEqual([4, 9]);
  });
  it("keeps resolved mistakes out", async () => {
    h.misses = [miss(1, "2026-12-01T08:00:00Z", false), miss(2, "2026-12-03T08:00:00Z")];
    expect((await get()).body.map((q) => q.id)).toEqual([2]);
  });
  it("still cuts the page at the requested limit, from the oldest end", async () => {
    h.misses = Array.from({ length: 5 }, (_, i) => miss(i + 1, `2026-12-0${i + 1}T08:00:00Z`));
    expect((await get("&limit=2")).body.map((q) => q.id)).toEqual([1, 2]);
  });
  it("reaches the oldest mistake of a learner with more than 200 open", async () => {
    h.misses = Array.from({ length: 450 }, (_, i) => miss(i + 1, new Date(Date.UTC(2026, 0, 1) + i * 3600_000).toISOString()));
    const { body } = await get("&limit=200");
    expect(body).toHaveLength(200);
    expect(body[0].id).toBe(1);
    expect(body[199].id).toBe(200);
  });
  const reads = () => h.calls.filter((c) => c.table === "rpc:get_mistake_rows").length;
  const many = (n: number) => Array.from({ length: n }, (_, i) => miss(i + 1, new Date(Date.UTC(2026, 0, 1) + i * 3600_000).toISOString()));
  it("asks for one question with one read, or two when the list is longer than a page", async () => {
    h.misses = many(120);
    expect((await get("&limit=1")).body.map((q) => q.id)).toEqual([1]);
    expect(reads()).toBe(1);
    h.calls = []; h.misses = many(850);
    expect((await get("&limit=1&excludeIds=1,2,3")).body.map((q) => q.id)).toEqual([4]);
    expect(reads()).toBe(2);
  });
  it("walks on when the oldest page holds nothing usable, and never repeats a question", async () => {
    h.misses = many(450).map((m) => (m.question_id <= 230 ? { ...m, is_active: false } : m));
    const { body } = await get("&limit=30");
    expect(body.map((q) => q.id)).toEqual(Array.from({ length: 30 }, (_, i) => 231 + i));
    expect(reads()).toBe(3);
  });
});
