/** assistant-1225, SPEC section 5: GET /api/ai-help/start, the caller's own last wrong answer. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { createFakeSupabase, eqVal, type FakeCall } from "../helpers/fake-supabase";

const UID = "11111111-1111-4111-8111-111111111111";
const h = vi.hoisted(() => ({
  sb: null as unknown, session: null as string | null, guard: null as unknown, flags: {} as Record<string, boolean>,
  readable: null as number[] | null, asked: [] as number[][],
}));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.sb }));
vi.mock("@/lib/auth-guard", () => ({ resolveOptionalUser: () => h.session, requireUser: async () => h.guard, isPaidAccess: (g: { tier: string }) => g.tier === "pro" }));
vi.mock("@/lib/admin/flags", () => ({ flag: async (k: string) => h.flags[k] === true }));
vi.mock("@/lib/free-access", () => ({
  filterFreeAccessibleQuestions: async (_sb: unknown, _u: string, ids: number[]) => {
    h.asked.push(ids);
    if (h.readable === null) throw new Error("db down");
    return { allowed: new Set(ids.filter((id) => h.readable!.includes(id))), denied: [], cappedExams: [] };
  },
}));

import { GET } from "@/app/api/ai-help/start/route";
import { parseMentorEntry } from "@/components/mentor/entry";
import { mentorEntryHref } from "@/components/mentor/entries/href";

const q = (id: number, over: Record<string, unknown> = {}) => ({
  id, question: `Frage ${id}: Welche Befunde passen zum nephrotischen Syndrom?`, answer: "Hypoalbuminämie", distractors: null,
  choices: [{ text: "Hypoalbuminämie", correct: true }, { text: "Ödeme", correct: true }, { text: "Polyglobulie", correct: false }, { text: "Ikterus", correct: false }], ...over,
});
let calls: FakeCall[] = [];
function world(history: Array<{ question_id: number | null; user_answer: string | null }>, questions: Array<Record<string, unknown>>, fail?: string) {
  const fake = createFakeSupabase((c) => {
    if (c.table === fail) return { error: { code: "57014" } };
    if (c.table === "answer_history") return { data: history };
    if (c.table === "questions") return { data: questions };
    return {};
  });
  h.sb = fake.sb;
  calls = fake.calls;
}
const get = async () => {
  const res = await GET(new NextRequest("http://localhost/api/ai-help/start"));
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  return (await res.json()).lastWrong;
};

beforeEach(() => {
  h.session = UID;
  h.guard = { userId: UID, tier: "pro", role: "user" };
  h.flags = { mentor_start_v3: true };
  h.readable = [];
  h.asked = [];
  vi.stubEnv("AI_FEATURES_ENABLED", "true");
  vi.stubEnv("AI_PROVIDER_MODE", "auto");
  world([{ question_id: 1, user_answer: "Polyglobulie" }], [q(1)]);
});
afterEach(() => vi.unstubAllEnvs());

describe("GET /api/ai-help/start", () => {
  it("answers the last wrong answer of the caller, of the last 14 days only", async () => {
    expect(await get()).toEqual({ questionId: 1, stem: "Frage 1: Welche Befunde passen zum nephrotischen Syndrom?", selected: "Polyglobulie" });
    const read = calls[0];
    expect(read.table).toBe("answer_history");
    expect(eqVal(read, "user_id")).toBe(UID);
    expect(eqVal(read, "is_correct")).toBe(false);
    const since = Date.parse(String(read.filters.find((f) => f.kind === "gte" && f.column === "created_at")?.value));
    expect(Math.abs(Date.now() - 14 * 86_400_000 - since)).toBeLessThan(5_000);
    expect(calls[1].filters).toContainEqual({ kind: "eq", column: "is_active", value: true });
  });
  it("signed out, switch off, refused session or a failed read: null, without a read where possible", async () => {
    h.session = null;
    expect(await get()).toBeNull();
    h.session = UID;
    h.flags = {};
    expect(await get()).toBeNull();
    expect(calls).toEqual([]);
    h.flags = { mentor_start_v3: true };
    h.guard = { error: NextResponse.json({}, { status: 403 }) };
    expect(await get()).toBeNull();
    h.guard = { userId: UID, tier: "pro" };
    world([{ question_id: 1, user_answer: "Polyglobulie" }], [q(1)], "questions");
    expect(await get()).toBeNull();
  });
  it("names the learner's exam for the topic and the date starter, without a read of its own", async () => {
    const body = async () => (await GET(new NextRequest("http://localhost/api/ai-help/start"))).json();
    h.guard = { userId: UID, tier: "pro", profile: { activeExam: "pharma" } };
    expect((await body()).exam).toBe("pharma");
    expect(calls.map((c) => c.table)).toEqual(["answer_history", "questions"]);
    world([{ question_id: 1, user_answer: "Polyglobulie" }], [q(1)], "answer_history");
    expect(await body()).toEqual({ lastWrong: null, exam: "pharma" });
    h.guard = { userId: UID, tier: "pro", profile: { activeExam: "something else" } };
    expect((await body()).exam).toBeNull();
    h.session = null;
    expect(await body()).toEqual({ lastWrong: null, exam: null });
  });
  it("names the bank of the question, which need not be the active exam: the way back needs it", async () => {
    h.guard = { userId: UID, tier: "pro", profile: { activeExam: "kenntnispruefung" } };
    world([{ question_id: 1, user_answer: "Polyglobulie" }], [q(1, { exam_type: "kmp_innsbruck" })]);
    const body = await (await GET(new NextRequest("http://localhost/api/ai-help/start"))).json();
    expect(body.exam).toBe("kenntnispruefung");
    expect(body.lastWrong).toMatchObject({ questionId: 1, exam: "kmp_innsbruck" });
    expect(calls[1].columns).toContain("exam_type");
    world([{ question_id: 1, user_answer: "Polyglobulie" }], [q(1, { exam_type: "something else" })]);
    expect(await get()).not.toHaveProperty("exam");
  });
  it("several options come back in the form the explain entry reads", async () => {
    world([{ question_id: 1, user_answer: "Polyglobulie | Ikterus" }], [q(1)]);
    const last = await get();
    expect(last.selected).toBe("Polyglobulie; Ikterus");
    const href = mentorEntryHref({ mode: "explain", from: "nav", questionId: last.questionId, answered: true, selectedOptionText: last.selected });
    expect(parseMentorEntry(href.split("?")[1])).toMatchObject({ mode: "explain", questionId: 1, selectedOptionText: "Polyglobulie; Ikterus" });
  });
  it("an option whose own text holds the separator is one option", async () => {
    world([{ question_id: 1, user_answer: "A | B" }], [q(1, { choices: [{ text: "C", correct: true }, { text: "A | B", correct: false }] })]);
    expect((await get()).selected).toBe("A | B");
  });
  it("a choice longer than the entry takes is left out, the question stays", async () => {
    const long = "x".repeat(301);
    world([{ question_id: 1, user_answer: long }], [q(1, { choices: [{ text: "C", correct: true }, { text: long, correct: false }] })]);
    expect(await get()).toMatchObject({ questionId: 1, selected: null });
  });
  it("skips what cannot be explained: inactive, no options, self grades, changed options, a flashcard that stored the key", async () => {
    world([
      { question_id: null, user_answer: "x" }, { question_id: 9, user_answer: "Polyglobulie" }, { question_id: 2, user_answer: "self:unknown" }, { question_id: 3, user_answer: null },
      { question_id: 4, user_answer: "Alte Option" }, { question_id: 5, user_answer: "Hypoalbuminämie" }, { question_id: 6, user_answer: "Ikterus" },
    ], [q(2, { choices: null }), q(3), q(4), q(5, { choices: [{ text: "Hypoalbuminämie", correct: true }, { text: "Ikterus", correct: false }] }), q(6)]);
    expect((await get()).questionId).toBe(6);
    world([{ question_id: 4, user_answer: "Alte Option" }], [q(4)]);
    expect(await get()).toBeNull();
  });
  it("free access: only a question the learner may read; an unreadable allowance is null", async () => {
    h.guard = { userId: UID, tier: "free" };
    world([{ question_id: 1, user_answer: "Polyglobulie" }, { question_id: 2, user_answer: "Ikterus" }], [q(1), q(2)]);
    h.readable = [2];
    expect((await get()).questionId).toBe(2);
    expect(h.asked).toEqual([[1, 2]]);
    h.readable = [];
    expect(await get()).toBeNull();
    h.readable = null;
    expect(await get()).toBeNull();
  });
  it("the stem is cut at a word, 90 characters at most", async () => {
    world([{ question_id: 1, user_answer: "Polyglobulie" }], [q(1, { question: "Ein 54-jähriger   Patient\nkommt mit Beinödemen, Müdigkeit und schäumendem Urin in die Ambulanz, welche Befunde passen dazu?" })]);
    const { stem } = await get();
    expect(stem).toBe("Ein 54-jähriger Patient kommt mit Beinödemen, Müdigkeit und schäumendem Urin in die…");
    expect(stem.length).toBeLessThanOrEqual(90);
    world([{ question_id: 1, user_answer: "Polyglobulie" }], [q(1, { question: "x".repeat(200) })]);
    expect((await get()).stem).toHaveLength(90);
  });
});
