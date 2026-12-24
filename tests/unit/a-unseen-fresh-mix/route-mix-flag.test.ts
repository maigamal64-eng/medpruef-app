/**
 * a-unseen-mix-build-1214: the route passes p_fresh_mix only behind the
 * UNSEEN_FRESH_MIX_ENABLED flag (default off). Off, the payload is today's
 * 13 arguments, so the route can deploy before the migration without a
 * PostgREST "function not found". On, an unseen draw that is not a list page
 * asks for the mix; list pages, other modes and free learners never get it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall } from "../helpers/fake-supabase";
import { freeSetIds, resetOpeningCacheForTests } from "@/lib/free-set";
import { resetFreeSetLiveCacheForTests } from "@/lib/free-tier";

const EXAM = "kenntnispruefung";
const USER = "11111111-1111-4111-8111-111111111111";
const FREE = [...freeSetIds(EXAM)];
const PAID_BANK = Array.from({ length: 30 }, (_, i) => 700_000 + i);

const h = vi.hoisted(() => ({ tier: "pro", calls: [] as FakeCall[] }));
vi.mock("@/lib/auth-guard", () => ({ resolveOptionalUser: () => "11111111-1111-4111-8111-111111111111" }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: vi.fn() }));
vi.mock("@/lib/free-access", async (orig) => ({ ...(await orig<typeof import("@/lib/free-access")>()), logFreeCapHit: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => {
  const { sb, calls } = createFakeSupabase((c) => {
    if (c.table === "users") return { data: { id: "11111111-1111-4111-8111-111111111111", tier: h.tier, role: "user", tier_expires_at: h.tier === "pro" ? "2099-01-01T00:00:00Z" : null } };
    if (c.table === "answer_history") return { data: [{ question_id: 999_999 }] };
    if (c.table === "rpc:get_study_question_ids") {
      const p = c.payload as { p_allowed_ids: number[] | null; p_limit: number };
      // The database intersects the allow list with the bank; it never invents ids of its own.
      const allowed = p.p_allowed_ids ? new Set(p.p_allowed_ids) : null;
      const pool = allowed ? FREE.filter((id) => allowed.has(id)) : PAID_BANK;
      return { data: pool.slice(0, p.p_limit).map((id) => ({ question_id: id })) };
    }
    if (c.table === "questions") {
      const inIds = c.filters.find((f) => f.kind === "in")?.value as number[] | undefined;
      return { data: (inIds ?? []).map((id) => ({ id, topic: "Psychiatrie", exam_type: "kenntnispruefung", is_active: true, question: `Q${id}`, answer: "A", choices: [{ text: "A", correct: true }, { text: "B", correct: false }] })) };
    }
    return { data: [] };
  });
  h.calls = calls;
  return sb;
} }));

import { GET } from "@/app/api/questions/route";

const get = (query: string) => GET(new NextRequest(`https://x/api/questions?examSource=${EXAM}&${query}`));
const rpcPayload = () => h.calls.find((c) => c.table === "rpc:get_study_question_ids")?.payload as Record<string, unknown> | undefined;

beforeEach(() => {
  h.tier = "pro";
  process.env.FREE_TIER_ENFORCED = "true";
  delete process.env.UNSEEN_FRESH_MIX_ENABLED;
  resetFreeSetLiveCacheForTests();
  resetOpeningCacheForTests();
});
afterEach(() => { delete process.env.UNSEEN_FRESH_MIX_ENABLED; });

describe("a-unseen-fresh-mix route flag", () => {
  it("flag absent: the RPC payload has no p_fresh_mix key (today's draw, safe before the migration)", async () => {
    await get("practiceMode=unseen&limit=5");
    const p = rpcPayload();
    expect(p).toBeDefined();
    expect("p_fresh_mix" in (p as object)).toBe(false);
  });

  it("flag set to anything but the literal true: still absent", async () => {
    process.env.UNSEEN_FRESH_MIX_ENABLED = "1";
    await get("practiceMode=unseen&limit=5");
    expect("p_fresh_mix" in (rpcPayload() as object)).toBe(false);
  });

  it("flag on, unseen draw: p_fresh_mix is true", async () => {
    process.env.UNSEEN_FRESH_MIX_ENABLED = "true";
    await get("practiceMode=unseen&limit=5");
    expect(rpcPayload()?.p_fresh_mix).toBe(true);
  });

  it("flag on, list=1 page: the key is omitted (stable id order)", async () => {
    process.env.UNSEEN_FRESH_MIX_ENABLED = "true";
    await get("practiceMode=unseen&list=1&offset=20&limit=5");
    expect("p_fresh_mix" in (rpcPayload() as object)).toBe(false);
  });

  it("flag on, wrong and review modes: the key is omitted (works even on the 13-argument function)", async () => {
    process.env.UNSEEN_FRESH_MIX_ENABLED = "true";
    await get("practiceMode=wrong&limit=5");
    expect("p_fresh_mix" in (rpcPayload() as object)).toBe(false);
    // A review round reads the schedule directly; the function keeps the review list pages.
    await get("practiceMode=review&limit=5");
    expect(rpcPayload()).toBeUndefined();
    await get("practiceMode=review&list=1&limit=5");
    expect("p_fresh_mix" in (rpcPayload() as object)).toBe(false);
  });

  it("free learner, flag on: p_allowed_ids still passed as before and every id is inside the readable set", async () => {
    h.tier = "free";
    process.env.UNSEEN_FRESH_MIX_ENABLED = "true";
    const res = await get("practiceMode=unseen&topic=Psychiatrie&limit=5");
    const p = rpcPayload();
    expect(Array.isArray(p?.p_allowed_ids)).toBe(true);
    expect((p?.p_allowed_ids as number[]).length).toBeGreaterThan(0);
    for (const id of p?.p_allowed_ids as number[]) expect(FREE).toContain(id);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    expect((body as unknown[]).length).toBeGreaterThan(0);
    for (const q of body as { id: number }[]) expect(FREE).toContain(q.id);
    void USER;
  });
});
