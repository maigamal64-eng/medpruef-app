/**
 * GET /api/questions, which rows a round starts with:
 * - review rounds serve what "Heute fällig" counts, most overdue first,
 * - a batch smaller than its pool is drawn at random, not always the first rows,
 * - an exam with a search term gets the size it asked for.
 *
 * The real supabase-js client talks to a small in-memory REST stand-in, so the
 * test covers the request the database receives: filters, order and limit.
 */
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { freeSetIds } from "@/lib/free-set";
import { buildDueSummary } from "@/lib/master-learning/due-summary";

const USER = "11111111-1111-4111-8111-111111111111";
type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, urls: [] as URL[], fail: "" }));

/** The filters this route sends: eq, lt, in, not.in, is.null and the ILIKE pair of a search. */
function matches(row: Row, column: string, condition: string): boolean {
  const value = column.split(".").reduce<unknown>((at, key) => (at as Row | undefined)?.[key], row);
  const [op, ...rest] = condition.split(".");
  const wanted = rest.join(".");
  const list = () => wanted.replace(/^\(|\)$/g, "").split(",").map((v) => v.replace(/^"|"$/g, ""));
  if (op === "not") return !matches(row, column, wanted);
  if (op === "eq") return String(value) === wanted;
  if (op === "lt") return Date.parse(String(value)) < Date.parse(wanted);
  if (op === "in") return list().includes(String(value));
  if (op === "is") return value === null || value === undefined;
  if (op === "ov" || op === "cs") return true;
  throw new Error(`Unsupported filter ${column}=${condition}`);
}

function rest(input: RequestInfo | URL): Response {
  const url = new URL(String(input));
  h.urls.push(url);
  const table = url.pathname.split("/").pop()!;
  if (table === h.fail) return Response.json({ message: "permission denied", code: "42501" }, { status: 403 });
  const embed = (url.searchParams.get("select") ?? "").includes("questions!inner(");
  let rows = (h.tables[table] ?? []).map((row) =>
    embed ? { ...row, questions: h.tables.questions.find((q) => q.id === row.question_id) } : row);
  for (const [key, condition] of url.searchParams) {
    if (["select", "order", "limit", "offset"].includes(key)) continue;
    if (key === "or") {
      const term = /question\.ilike\.%(.*?)%/.exec(condition)![1].toLowerCase();
      rows = rows.filter((row) => String((row as Row).question).toLowerCase().includes(term));
      continue;
    }
    rows = rows.filter((row) => matches(row, key, condition));
  }
  const order = (url.searchParams.get("order") ?? "").split(",").filter(Boolean).map((part) => part.split(".")[0]);
  if (order.length > 0) {
    rows = [...rows].sort((a, b) => {
      for (const key of order) {
        const [x, y] = [(a as Row)[key], (b as Row)[key]] as (string | number)[];
        if (x !== y) return x < y ? -1 : 1;
      }
      return 0;
    });
  }
  const limit = url.searchParams.get("limit");
  return Response.json(limit ? rows.slice(0, Number(limit)) : rows);
}

vi.mock("@/lib/auth-guard", () => ({ resolveOptionalUser: () => "11111111-1111-4111-8111-111111111111" }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () => createClient("https://db.test", "key", { auth: { persistSession: false }, global: { fetch: async (input) => rest(input) } }),
}));
import { GET } from "@/app/api/questions/route";

const question = (id: number, extra: Row = {}): Row => ({
  id, topic: "HNO", exam_type: "kenntnispruefung", is_active: true, question: `Frage ${id}`, answer: "A",
  choices: [{ text: "A", correct: true }, { text: "B", correct: false }], ...extra,
});
const due = (question_id: number, next_review_at: string, ease_factor = 2.5): Row => ({ user_id: USER, question_id, next_review_at, ease_factor });
const get = async (qs: string) => {
  const res = await GET(new NextRequest(`https://x.test/api/questions?examSource=kenntnispruefung&${qs}`));
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: number }[]).map((q) => q.id);
};
const readsOf = (table: string) => h.urls.filter((u) => u.pathname.endsWith(`/${table}`));

beforeEach(() => {
  h.urls = [];
  h.fail = "";
  h.tables = { users: [{ id: USER, tier: "pro", tier_expires_at: null, role: "user" }], questions: [], user_question_progress: [] };
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("due reviews: one rule for the count and the round", () => {
  // 09:00 in Vienna on 23 December (UTC+1).
  const now = new Date("2026-12-23T08:00:00Z");
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now });
    h.tables.questions = [1, 2, 3, 4, 5, 6].map((id) => question(id)).concat(question(7, { topic: "Neurologie" }), question(8, { is_active: false }));
    h.tables.user_question_progress = [
      due(1, "2026-12-23T19:00:00Z"), // 20:00 today
      due(2, "2026-12-14T09:00:00Z"), // nine days overdue
      due(3, "2026-12-23T22:59:59Z"), // last second of today
      due(4, "2026-12-23T23:00:00Z"), // midnight: tomorrow
      due(5, "2026-12-14T09:00:00Z", 1.3), // as overdue as 2, but harder
      due(7, "2026-12-10T09:00:00Z"),
      due(8, "2026-12-01T09:00:00Z"),
    ];
  });

  it("serves the reviews due later today, most overdue first, and nothing of tomorrow", async () => {
    expect(await get("practiceMode=review&limit=20")).toEqual([7, 5, 2, 1, 3]);
    const rows = h.tables.user_question_progress.filter((r) => r.question_id !== 8)
      .map((r) => ({ questionId: r.question_id as number, nextReviewAt: r.next_review_at as string, ease: r.ease_factor as number }));
    expect(buildDueSummary(rows, { now, entitled: true })).toMatchObject({ dueToday: 5 });
  });

  it("keeps the topic and the questions already seen in the session out", async () => {
    expect(await get("practiceMode=review&limit=1&topic=HNO&excludeIds=5,2")).toEqual([1]);
  });

  it("joins the backlog on ids and loads full rows only for the round", async () => {
    await get("practiceMode=review&limit=1");
    expect(readsOf("user_question_progress").map((u) => u.searchParams.get("select"))).toEqual(["question_id,questions!inner(id)"]);
    expect(readsOf("questions").map((u) => u.searchParams.get("id"))).toEqual(["in.(7)"]);
  });

  it("a failed schedule read asks for a retry instead of an empty round", async () => {
    h.fail = "user_question_progress";
    const res = await GET(new NextRequest("https://x.test/api/questions?examSource=kenntnispruefung&practiceMode=review&limit=1"));
    expect(res.status).toBe(503);
  });

  it("practice of all questions starts with the same reviews", async () => {
    h.tables.answer_history = [{ user_id: USER, question_id: 2, questions: { exam_type: "kenntnispruefung" } }];
    expect(await get("practiceMode=all&topic=HNO&limit=4")).toEqual([5, 2, 1, 3]);
  });

  it("ends the day at midnight in Vienna, summer time included", async () => {
    vi.setSystemTime(new Date("2026-07-01T08:00:00Z"));
    h.tables.user_question_progress = [due(1, "2026-07-01T21:59:59Z"), due(2, "2026-07-01T22:00:00Z")];
    expect(await get("practiceMode=review&limit=20")).toEqual([1]);
  });
});

describe("a batch smaller than its pool", () => {
  const pool = Array.from({ length: 120 }, (_, i) => i + 1);
  /** Two fixed random sequences, so the two draws differ for a reason. */
  const seed = (start: number) => { let x = start; vi.spyOn(Math, "random").mockImplementation(() => (x = (x * 16807) % 2147483647) / 2147483647); };
  const draw = async (qs: string, start: number) => { seed(start); return get(qs); };
  beforeEach(() => { h.tables.questions = pool.map((id) => question(id, { question: `EKG Frage ${id}` })); });

  it.each([
    ["saved questions", `ids=${pool.join(",")}&practiceMode=exam&limit=50`],
    ["a search term", "search=EKG&practiceMode=exam&limit=50"],
  ])("an exam from %s draws 50 of 120, and another 50 the next time", async (_name, qs) => {
    const [first, second] = [await draw(qs, 1), await draw(qs, 99)];
    for (const ids of [first, second]) {
      expect(new Set(ids).size).toBe(50);
      expect(ids.every((id) => pool.includes(id))).toBe(true);
    }
    expect([...first].sort((a, b) => a - b)).not.toEqual([...second].sort((a, b) => a - b));
  });

  it("a round cut from a longer saved list starts at a random question", async () => {
    const qs = `ids=${pool.join(",")}&draw=random&limit=1`;
    expect(await draw(qs, 1)).not.toEqual(await draw(qs, 99));
  });

  it("one question of a handed-over list, one linked question and a full list cost one read", async () => {
    for (const [qs, count] of [[`ids=${pool.join(",")}&limit=1`, 1], ["ids=7&limit=1", 1], ["ids=7,8,9&limit=20", 3]] as const) {
      h.urls = [];
      expect(await get(qs)).toHaveLength(count);
      expect(readsOf("questions")).toHaveLength(1);
    }
  });

  it("the search dialog keeps its 30 hits", async () => {
    expect(await get("search=EKG&limit=50")).toEqual(pool.slice(0, 30));
  });

  it("a free account keeps its limit of 30 hits from its free questions, in an exam too", async () => {
    vi.stubEnv("FREE_TIER_ENFORCED", "true");
    h.tables.users = [{ id: USER, tier: "free", tier_expires_at: null, role: "user" }];
    h.tables.answer_history = [];
    const freeIds = [...freeSetIds("kenntnispruefung")];
    h.tables.questions.push(...freeIds.map((id) => question(id, { question: `EKG Frage ${id}` })));
    const ids = await get("search=EKG&practiceMode=exam&limit=50");
    expect(ids).toHaveLength(30);
    expect(ids.every((id) => freeIds.includes(id))).toBe(true);
  });
});

describe("open mistakes round", () => {
  // 150 open mistakes, the highest id missed first.
  const at = (id: number) => new Date(Date.UTC(2026, 10, 1) - id * 3_600_000).toISOString();
  beforeEach(() => {
    const ids = Array.from({ length: 150 }, (_, i) => i + 1);
    h.tables.questions = ids.map((id) => question(id, { question: id % 10 === 0 ? `EKG ${id}` : `Frage ${id}` }));
    h.tables.get_mistake_rows = ids.map((id) => ({ question_id: id, is_active: id !== 150, last_wrong_at: at(id) }));
  });

  it("loads full rows for the round only, not for every open mistake", async () => {
    expect(await get("practiceMode=wrong&open=1&limit=1&excludeIds=149")).toEqual([148]);
    expect(readsOf("questions").map((u) => [u.searchParams.get("select"), u.searchParams.get("id")])).toEqual([["*", "in.(148)"]]);
  });

  it("with a search or year filter reads ids for the pool and full rows for the round", async () => {
    expect(await get("practiceMode=wrong&open=1&limit=2&search=EKG")).toEqual([140, 130]);
    expect(readsOf("questions").map((u) => u.searchParams.get("select"))).toEqual(["id", "*"]);
    expect(readsOf("questions")[1].searchParams.get("id")).toBe("in.(140,130)");
  });

  it("a failed question read asks for a retry", async () => {
    h.fail = "questions";
    const res = await GET(new NextRequest("https://x.test/api/questions?examSource=kenntnispruefung&practiceMode=wrong&open=1&limit=1"));
    expect(res.status).toBe(503);
  });
});
