/** GET /api/questions?practiceMode=wrong&open=1 serves only mistakes whose next right answer counts. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { addQuestion, answered, db, HOUR, mistake, readsOf, reset, USER } from "./learner-db";

const h = vi.hoisted(() => ({ captured: [] as { phase?: string }[] }));
vi.mock("@/lib/auth-guard", () => ({ resolveOptionalUser: () => "11111111-1111-4111-8111-111111111111" }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: (_e: unknown, context: { phase?: string }) => { h.captured.push(context); } }));
vi.mock("@/lib/supabase", async () => {
  const { client: fake } = await import("./learner-db");
  return { getServiceClient: () => fake() };
});
import { GET } from "@/app/api/questions/route";

const round = async (extra = "") => {
  const res = await GET(new NextRequest(`https://x.test/api/questions?examSource=kenntnispruefung&practiceMode=wrong&open=1&limit=1${extra}`));
  const body = await res.json() as { id: number }[];
  return { status: res.status, ids: Array.isArray(body) ? body.map((q) => q.id) : null, waiting: res.headers.get("x-mistakes-waiting"), nextAt: res.headers.get("x-mistakes-next-at") };
};
/** Answers the way the quiz does: one question at a time, the seen ones excluded. */
async function play(max = 300, extra = "") {
  const seen: number[] = [];
  while (seen.length < max) {
    const { ids } = await round(`${extra}${seen.length ? `&excludeIds=${seen.join(",")}` : ""}`);
    if (!ids?.length) break;
    seen.push(ids[0]);
  }
  return seen;
}

beforeEach(() => { reset(); h.captured = []; vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(db.now); });
afterEach(() => { vi.useRealTimers(); });

describe("the open mistakes round after a break", () => {
  it("52 open, 49 right today: serves the 3 left, then nothing, and says when the next ones count", async () => {
    // The oldest misses are the ones already right today: they used to come first again.
    for (let id = 1; id <= 52; id++) mistake(id, 300 - id, id <= 49 ? [10 - id / 10] : []);
    expect(await play()).toEqual([50, 51, 52]);
    expect(await round("&excludeIds=50,51,52")).toMatchObject({ status: 200, ids: [], waiting: "49", nextAt: new Date(db.now + (24 - 9.9) * 3_600_000).toISOString() });
  });

  it("waits 24 hours from the first right answer, not until the next calendar day", async () => {
    mistake(1, 100, [23]);
    mistake(2, 90, [25]);
    mistake(3, 80, [24]);
    expect(await play()).toEqual([2, 3]);
  });

  it("the first right answer decides, also when a later one is only hours old", async () => {
    // Right 30 h and 20 h ago: 10 h apart, so still open, and a right answer now would count.
    mistake(1, 100, [30, 20]);
    // Two right answers on the same day: the wait runs from the first.
    mistake(2, 90, [8, 2]);
    // Right 26 h and 23 h ago.
    mistake(3, 80, [26, 23]);
    expect(await play()).toEqual([1, 3]);
    expect((await round("&excludeIds=1,3")).nextAt).toBe(new Date(db.now + 16 * 3_600_000).toISOString());
  });

  it("a new miss makes a waiting question ready at once", async () => {
    mistake(1, 100, [6]);
    answered(1, 1, false);
    mistake(2, 90, [6]);
    expect(await play()).toEqual([1]);
  });

  it("a right answer from before the last miss is no reason to wait", async () => {
    addQuestion(1);
    answered(1, 50, false); answered(1, 5, true); answered(1, 4, false);
    expect(await play()).toEqual([1]);
  });

  it("another learner's right answers change nothing", async () => {
    mistake(1, 100);
    answered(1, 2, true, "22222222-2222-4222-8222-222222222222");
    expect(await play()).toEqual([1]);
    expect(readsOf("answer_history").every((u) => u.searchParams.get("user_id") === `eq.${USER}`)).toBe(true);
  });

  it("more than 200 open: walks past a whole page of waiting ones to the oldest ready one", async () => {
    // Ids 1 to 230 are the oldest misses and right today.
    for (let id = 1; id <= 450; id++) mistake(id, 1000 - id, id <= 230 ? [3] : []);
    expect((await round()).ids).toEqual([231]);
    // First page, the oldest page and the one before it.
    expect(db.bodies.map((b) => b.p_offset)).toEqual([0, 250, 200]);
    db.bodies = [];
    expect((await round("&excludeIds=231")).ids).toEqual([232]);
  });

  it("more than 200 open and nothing waiting still costs two rule reads", async () => {
    for (let id = 1; id <= 450; id++) mistake(id, 1000 - id);
    expect((await round()).ids).toEqual([1]);
    expect(db.bodies.map((b) => b.p_offset)).toEqual([0, 250]);
  });

  it("a tag or MCQ filter works on the ready ones and counts only its own waiting ones", async () => {
    mistake(1, 100, [5], { tags: ["naht"] });
    mistake(2, 90, [], { tags: ["naht"] });
    mistake(3, 80, [], { tags: ["naht"], choices: null });
    mistake(4, 70, [4]);
    mistake(5, 60);
    expect(await play(9, "&tags=naht")).toEqual([2, 3]);
    expect(await play(9, "&tags=naht&mcqOnly=1")).toEqual([2]);
    expect(await round("&tags=naht&excludeIds=2,3")).toMatchObject({ ids: [], waiting: "1", nextAt: new Date(db.now + 19 * 3_600_000).toISOString() });
    // Nothing with this tag at all: no word about waiting questions.
    expect(await round("&tags=anderes")).toMatchObject({ ids: [], waiting: null, nextAt: null });
  });

  it("reads the learner's right answers of two days once, past the 1,000 row limit", async () => {
    for (let id = 1000; id < 2100; id++) answered(id, 40 - (id - 1000) / 100, true);
    mistake(1, 100, [1]);
    mistake(2, 90);
    expect((await round()).ids).toEqual([2]);
    const reads = readsOf("answer_history");
    expect(reads.map((u) => u.searchParams.get("offset"))).toEqual(["0", "1000"]);
    expect(reads[0].searchParams.get("created_at")).toBe(`gte.${new Date(db.now - 48 * 3_600_000).toISOString()}`);
  });

  it("when the answers cannot be read it serves today's round and reports the error", async () => {
    mistake(1, 100, [3]);
    mistake(2, 90);
    db.fail = "answer_history";
    expect(await round()).toMatchObject({ status: 200, ids: [1] });
    expect(h.captured.map((c) => c.phase)).toEqual(["open-mistakes-waiting"]);
    expect((await round("&excludeIds=1,2")).waiting).toBeNull();
  });

  it("two days of answers decide the same as the whole history", async () => {
    // A small fixed random sequence over 14 days, close to the 24 and 48 hour edges.
    let x = 7;
    const random = () => (x = (x * 16807) % 2147483647) / 2147483647;
    for (let id = 1; id <= 180; id++) {
      addQuestion(id);
      for (let n = Math.floor(random() * 7) + 1; n > 0; n--) answered(id, Math.floor(random() * (random() < 0.7 ? 60 : 336)) + random(), random() < 0.6);
    }
    const expected = db.questions.map((q) => q.id).filter((id) => {
      const mine = db.answers.filter((a) => a.question_id === id).map((a) => ({ ok: a.is_correct, at: Date.parse(a.created_at) }));
      const lastMiss = Math.max(...mine.filter((a) => !a.ok).map((a) => a.at));
      if (!Number.isFinite(lastMiss)) return false;
      const right = mine.filter((a) => a.ok && a.at > lastMiss).map((a) => a.at).sort((a, b) => a - b);
      const corrected = right.some((at) => at >= right[0] + 24 * HOUR);
      return !corrected && !(right.length > 0 && right[0] + 24 * HOUR > db.now);
    });
    expect(expected.length).toBeGreaterThan(40);
    expect((await play()).sort((a, b) => a - b)).toEqual(expected);
  });

  it("no open mistake at all says nothing about waiting ones", async () => {
    mistake(1, 100, [60, 30]);
    expect(await round()).toMatchObject({ status: 200, ids: [], waiting: null });
  });
});
