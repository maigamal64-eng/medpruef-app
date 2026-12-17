/**
 * a-trial-read-limit-1217 (review a-free-bulk-read-review-1217 M1 + L4):
 * GET /api/questions caps explicit ids per call for non-admin callers and
 * rate limits every caller; paid and admin reads are otherwise unchanged.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({ role: "user", tier: "pro", calls: [] as FakeCall[] }));
vi.mock("@/lib/auth-guard", () => ({ resolveOptionalUser: () => "11111111-1111-4111-8111-111111111111" }));
vi.mock("@/lib/session", () => ({ verifySession: (t: string | null) => (t ? { userId: "11111111-1111-4111-8111-111111111111" } : null) }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () =>
    createFakeSupabase((c) => {
      h.calls.push(c);
      if (c.table === "users") return { data: { id: "11111111-1111-4111-8111-111111111111", tier: h.tier, role: h.role, tier_expires_at: null } };
      if (c.table === "questions") {
        const ids = (c.filters.find((f) => f.kind === "in")?.value as number[]) ?? [];
        return { data: ids.slice(0, c.limit ?? ids.length).map((id) => ({ id, topic: "HNO", exam_type: "kenntnispruefung", is_active: true, question: `Q${id}`, answer: "A", choices: [{ text: "A", correct: true }, { text: "B", correct: false }] })) };
      }
      return { data: [] };
    }).sb,
}));

const idsOf = (n: number) => Array.from({ length: n }, (_, i) => i + 1).join(",");
const get = async (qs: string, headers: Record<string, string> = {}) => {
  const { GET } = await import("@/app/api/questions/route");
  return GET(new NextRequest(`https://x.test/api/questions?${qs}`, { headers }));
};

beforeEach(() => {
  h.role = "user";
  h.tier = "pro";
  h.calls = [];
  vi.resetModules();
});

describe("ids cap", () => {
  it("serves a non-admin caller at most 200 rows of a 500 id request", async () => {
    const res = await get(`examSource=all&ids=${idsOf(500)}`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as unknown[]).length).toBe(200);
  });

  it("does not slice the ids: a filtered match beyond the 200th id is still found", async () => {
    await get(`examSource=all&ids=${idsOf(260)}`);
    const q = h.calls.find((c) => c.table === "questions")!;
    expect((q.filters.find((f) => f.kind === "in")?.value as number[]).length).toBe(260);
    expect(q.limit).toBe(200);
  });

  it("keeps a normal request (50 ids, the progress page) whole", async () => {
    const res = await get(`examSource=all&ids=${idsOf(50)}`);
    expect(((await res.json()) as unknown[]).length).toBe(50);
  });

  it("admin keeps the old 500 row ceiling", async () => {
    h.role = "admin";
    h.tier = "admin";
    const res = await get(`examSource=all&ids=${idsOf(500)}`);
    expect(((await res.json()) as unknown[]).length).toBe(500);
  });

  it("countOnly with many ids is not an export and is not capped", async () => {
    const res = await get(`examSource=all&countOnly=1&ids=${idsOf(500)}`);
    expect(res.status).toBe(200);
    expect(h.calls.every((c) => c.table !== "questions" || c.columns === "id")).toBe(true);
  });
});

describe("rate limit", () => {
  it("answers 429 with a German and English message after 240 calls a minute", async () => {
    let last = 200;
    const tok = { "x-session-token": "t" };
    for (let i = 0; i < 240; i++) last = (await get("examSource=kenntnispruefung&countOnly=1", tok)).status;
    expect(last).toBe(200);
    const res = await get("examSource=kenntnispruefung&countOnly=1", tok);
    expect(res.status).toBe(429);
    const body = (await res.json()) as { code: string; message: { de: string; en: string } };
    expect(body.code).toBe("QUESTIONS_RATE_LIMITED");
    expect(body.message.de.length).toBeGreaterThan(10);
    expect(body.message.en.length).toBeGreaterThan(10);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("a guest is bound by the IP bucket (600 a minute)", async () => {
    const ip = { "x-forwarded-for": "9.9.9.9" };
    for (let i = 0; i < 600; i++) await get("examSource=kenntnispruefung&countOnly=1", ip);
    expect((await get("examSource=kenntnispruefung&countOnly=1", ip)).status).toBe(429);
  });

  it("a normal burst of 30 calls is never blocked", async () => {
    for (let i = 0; i < 30; i++) expect((await get("examSource=kenntnispruefung&countOnly=1")).status).toBe(200);
  });
});
