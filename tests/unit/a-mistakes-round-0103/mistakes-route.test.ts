/** /api/user/mistakes: the first open page says what a round holds; the open total stays the rule's. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { addQuestion, answered, db, HOUR, mistake, readsOf, reset } from "./learner-db";

const h = vi.hoisted(() => ({ captured: [] as { phase?: string }[] }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: "11111111-1111-4111-8111-111111111111", role: "user", tier: "pro", tierExpiresAt: null }) }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: (_e: unknown, context: { phase?: string }) => { h.captured.push(context); } }));
vi.mock("@/lib/supabase", async () => {
  const { client } = await import("./learner-db");
  return { getServiceClient: () => client() };
});
import { GET } from "@/app/api/user/mistakes/route";

type Body = { totals: { open: number; corrected: number }; hasMore: boolean; rows: { id: number }[]; round?: { ready: number[]; waiting: number; nextAt: string | null } | null };
const get = async (qs = "") => {
  const res = await GET(new NextRequest(`https://x.test/api/user/mistakes?examSource=kenntnispruefung${qs}`));
  return { status: res.status, body: await res.json() as Body };
};
const inHours = (n: number) => new Date(db.now + n * HOUR).toISOString();

beforeEach(() => { reset(); h.captured = []; vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(db.now); });
afterEach(() => { vi.useRealTimers(); });

describe("/api/user/mistakes round", () => {
  it("52 open, 49 right today: the total stays 52, the round holds 3", async () => {
    for (let id = 1; id <= 52; id++) mistake(id, 300 - id, id <= 49 ? [10] : []);
    const { body } = await get();
    expect(body.totals.open).toBe(52);
    expect([...body.round!.ready].sort((a, b) => a - b)).toEqual([50, 51, 52]);
    expect(body.round).toMatchObject({ waiting: 49, nextAt: inHours(14) });
    // The list itself: 20 rows, newest miss first, as before.
    expect(body.rows.map((r) => r.id)).toEqual(Array.from({ length: 20 }, (_, i) => 52 - i));
    expect(body.hasMore).toBe(true);
    expect(db.bodies).toHaveLength(1);
  });

  it("a removed question is neither ready nor waiting", async () => {
    mistake(1, 100, [], { is_active: false });
    mistake(2, 90, [2], { is_active: false });
    mistake(3, 80);
    expect((await get()).body.round).toEqual({ ready: [3], waiting: 0, nextAt: null });
  });

  it("counts over every page of a long list, inside the chosen topic", async () => {
    for (let id = 1; id <= 450; id++) mistake(id, 1000 - id, id <= 230 ? [3] : [], { topic: id % 2 ? "Chirurgie" : "HNO" });
    const all = (await get()).body;
    expect(all.round!.ready).toHaveLength(200);
    expect(all.round!.waiting).toBe(230);
    const topic = (await get("&topic=HNO")).body;
    expect(topic.round!.ready).toHaveLength(110);
    expect(topic.round!.waiting).toBe(115);
  });

  it("a very long list: one rule read when the round is full, and the waiting ones are still all counted", async () => {
    // 1,500 open, the 300 oldest right today, 40 removed ones among them, 60 of another topic, 25 of another bank.
    for (let id = 1; id <= 1500; id++) {
      mistake(id, 2000 - id, id <= 300 ? [12 - id / 30] : [], { is_active: id > 40, topic: id > 40 && id <= 100 ? "HNO" : "Chirurgie", exam_type: id > 100 && id <= 125 ? "pharma" : "kenntnispruefung" });
    }
    // Right today without a miss, and corrected long ago: neither waits, although both were right in the last hours.
    for (let id = 2001; id <= 2150; id++) { addQuestion(id); answered(id, 2, true); }
    mistake(3000, 200, [100, 50, 1]);
    const all = (await get()).body.round!;
    expect(db.bodies.map((b) => b.p_offset)).toEqual([0]);
    expect(all.ready).toHaveLength(200);
    expect(all).toMatchObject({ waiting: 235, nextAt: new Date(db.now + (24 - 12 + 41 / 30) * HOUR).toISOString() });
    expect((await get("&topic=HNO")).body.round!.waiting).toBe(60);
    expect((await get("&topic=Chirurgie")).body.round!.waiting).toBe(175);
  });

  it("when only the waiting count of a long list fails, the round keeps its length", async () => {
    for (let id = 1; id <= 450; id++) mistake(id, 1000 - id, id <= 100 ? [3] : []);
    db.fail = "questions-in-scope";
    const { body } = await get();
    expect(body.round).toMatchObject({ waiting: 0, nextAt: null });
    expect(body.round!.ready).toHaveLength(200);
    expect(h.captured.map((c) => c.phase)).toEqual(["round"]);
  });

  describe("the read of the waiting count has an end (a-rel-0102-fix)", () => {
    /** 200 ready mistakes and older ones right today, each of those with that many older answers. */
    const longList = (rightToday: number, olderAnswers: number) => {
      for (let id = 1; id <= rightToday + 200; id++) {
        mistake(id, 1000 - id, id <= rightToday ? [3] : []);
        if (id <= rightToday) for (let k = 0; k < olderAnswers; k++) answered(id, 1100 + k, k % 2 === 0);
      }
    };
    const answerReads = () => readsOf("answer_history").filter((u) => u.searchParams.has("question_id")).map((u) => Number(u.searchParams.get("offset")));

    it("150 right today with 40 older answers each: still counted", async () => {
      longList(150, 40);
      const { body } = await get();
      expect(body.round).toMatchObject({ waiting: 150, nextAt: inHours(21) });
      expect(body.round!.ready).toHaveLength(200);
      expect(answerReads()).toEqual([0, 1000, 2000, 3000, 4000, 0, 1000, 2000]);
      expect(h.captured).toEqual([]);
    }, 20_000);
    it("a history without end: five pages, then the round goes on without the count", async () => {
      longList(100, 70);
      const { status, body } = await get();
      expect(status).toBe(200);
      expect(answerReads()).toEqual([0, 1000, 2000, 3000, 4000]);
      expect(body.round).toMatchObject({ waiting: 0, nextAt: null });
      expect(body.round!.ready).toHaveLength(200);
      expect(body.rows).toHaveLength(20);
      expect(h.captured.map((c) => c.phase)).toEqual(["round"]);
    }, 20_000);
    for (const slow of ["answer_history", "questions"] as const) it(`one time limit for all its reads, ${slow} slow: the list is never held back longer`, async () => {
      longList(250, 5);
      // One such read takes far longer than the limit, so the answer is only quick when that read is given up.
      db.slow = slow;
      const limits: number[] = [];
      const timeout = AbortSignal.timeout.bind(AbortSignal);
      const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => { limits.push(ms); return timeout(limits.length === 2 ? 50 : ms); });
      const began = performance.now();
      const { status, body } = await get();
      const took = performance.now() - began;
      spy.mockRestore();
      expect(took).toBeLessThan(db.slowMs - 1_000);
      expect(status).toBe(200);
      // One for the recent right answers, one for everything the waiting count reads.
      expect(limits).toEqual([3_000, 3_000]);
      expect(body.round).toMatchObject({ waiting: 0, nextAt: null });
      expect(body.round!.ready).toHaveLength(200);
      expect(h.captured.map((c) => c.phase)).toEqual(["round"]);
      expect(answerReads().length).toBeLessThan(3);
    }, 20_000);
  });

  it("other tabs and later pages carry no round and cost no extra read", async () => {
    for (let id = 1; id <= 30; id++) mistake(id, 300 - id, [1]);
    expect((await get("&offset=20")).body.round).toBeUndefined();
    expect((await get("&state=all")).body.round).toBeUndefined();
    expect(readsOf("answer_history")).toHaveLength(0);
  });

  it("without the recent answers the round is every open mistake, and the error is reported", async () => {
    mistake(1, 100, [3]);
    mistake(2, 90);
    db.fail = "answer_history";
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.round).toEqual({ ready: [2, 1], waiting: 0, nextAt: null });
    expect(h.captured.map((c) => c.phase)).toEqual(["round"]);
  });

  it("when a later page fails the list is still shown and the round is unknown", async () => {
    // 100 of the newest page wait, so the next page is needed for the round.
    for (let id = 1; id <= 250; id++) mistake(id, 1000 - id, id > 150 ? [2] : []);
    db.fail = "get_mistake_rows"; db.failFrom = 200;
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.rows).toHaveLength(20);
    expect(body.round).toBeNull();
  });
});
