// a-explain-button-u1-1214, acceptance 3 (SPEC section 5): a pre-answer "Frage erklären" turn
// (answered false, explain_action "question") never gives the model the key, the explanation or a bank row.
import { describe, expect, it } from "vitest";
import { createMentorBrain } from "@/lib/mentor/prompt/brain";
import { parseChatRequest } from "@/lib/mentor/guard";
import { buildTurnContext, createRunMentorTurn } from "@/lib/mentor/turn";
import type { MentorFinalEvent, MentorSseEvent } from "@/lib/mentor/contract";
import type { MentorDb } from "@/lib/mentor/tools/run";
import { FIND_QUESTIONS_NAME } from "@/lib/mentor/v2/find-questions";
import { ctx, fakeDb, makeLoader } from "./brain/helpers";
import { collect, makeDeps, request, turnInput } from "./core/helpers";
import { fixtures, golden, mkCtx, mkOutcome } from "../../mentor-eval/helpers";
import { effectiveExpect, scoreCase } from "../../mentor-eval/lib/score";

const row = { id: 42, question: "Which option fits?", choices: [{ text: "First", correct: true }, { text: "Second", correct: false }], answer: "KEY_CANARY", explanation: "EXPLANATION_CANARY", exam_type: "pharma", topic: "Topic" };
const QUESTION = { mode: "explain" as const, answered: false, explainAction: "question" as const, questionId: 42 };

function brainWith(data: unknown, opts: { v2?: boolean } = {}) {
  const fake = fakeDb({ questions: { data } });
  const fetched: number[][] = [];
  const searched: string[][] = [];
  const opened: number[] = [];
  const b = createMentorBrain({
    facts: makeLoader(),
    db: (): MentorDb => { opened.push(1); return fake.db; },
    ...(opts.v2 ? { v2: true, fetchBank: async (ids: readonly number[]) => { fetched.push([...ids]); return []; }, searchBank: async (a: { keywords: string[] }) => { searched.push(a.keywords); return []; } } : {}),
  });
  return { b, calls: fake.calls, fetched, searched, opened };
}

function finalOf(events: MentorSseEvent[]): MentorFinalEvent {
  const f = events.find((e) => e.type === "final");
  if (!f || f.type !== "final") throw new Error(`no final in ${JSON.stringify(events)}`);
  return f;
}

describe("R4 get_question before answering (explain_action question)", () => {
  it("strips every correct flag, the keyed answer and the explanation and marks question_only", async () => {
    const { b } = brainWith(row);
    const r = await b.runTool("get_question", { id: 42 }, ctx(QUESTION));
    const body = JSON.parse(r.content);
    expect(r.isError).toBeFalsy();
    expect(body.question.question_only).toBe(true);
    expect(body.question).not.toHaveProperty("hint_only");
    expect(body.question).not.toHaveProperty("keyed_answer");
    expect(body.question).not.toHaveProperty("explanation");
    expect(body.question.choices.map((c: { text: string }) => c.text)).toEqual(["First", "Second"]);
    for (const choice of body.question.choices) expect(choice).not.toHaveProperty("correct");
    expect(r.content).not.toMatch(/KEY_CANARY|EXPLANATION_CANARY/);
    expect(body).not.toHaveProperty("gloss_first");
    expect(body.instruction).toContain("Never say or imply which option is right or wrong");
    expect(body.instruction).toContain("Do not call find_questions in this turn.");
  });

  it("keeps the answer and the explanation out of the remembered corpus", async () => {
    const { b } = brainWith(row);
    await b.runTool("get_question", { id: 42 }, ctx({ ...QUESTION, lang: "en" }));
    const fact = b.resolveFact("question.42");
    expect(fact).not.toBeNull();
    expect(`${fact?.text_de ?? ""} ${fact?.text_en ?? ""}`).not.toMatch(/KEY_CANARY|EXPLANATION_CANARY/);
    expect(fact?.text_de).toContain("Which option fits?");
  });

  it("leaves the hint ladder and the answered card exactly as they were", async () => {
    const hint = JSON.parse((await brainWith(row).b.runTool("get_question", { id: 42 }, ctx({ mode: "explain", answered: false }))).content);
    expect(hint.question.hint_only).toBe(true);
    expect(hint.question).not.toHaveProperty("question_only");
    expect(hint.instruction).toBe("Give one guiding hint from the stem and unmarked choices only. Never identify a correct option. Do not assert an answer or invent a missing explanation.");
    const answered = JSON.parse((await brainWith(row).b.runTool("get_question", { id: 42 }, ctx({ mode: "explain", answered: true, explainAction: "question" }))).content);
    expect(answered.question.keyed_answer).toBe("KEY_CANARY");
    expect(answered.question).not.toHaveProperty("question_only");
  });
});

describe("R5 find_questions before answering", () => {
  it("returns an error without any DB read, with v2 on and off", async () => {
    for (const v2 of [true, false]) {
      const s = brainWith(row, { v2 });
      const r = await s.b.runTool(FIND_QUESTIONS_NAME, { query_de: "ACE-Hemmer", ids: [42] }, ctx(QUESTION));
      expect(r.isError, `v2=${v2}`).toBe(true);
      expect(JSON.parse(r.content).error).toBe("not available before the learner answers");
      expect(r.factIds).toEqual([]);
      expect(s.calls, `v2=${v2}`).toEqual([]);
      expect(s.opened, `v2=${v2}`).toEqual([]);
      expect(s.fetched).toEqual([]);
      expect(s.searched).toEqual([]);
    }
  });

  it("still runs find_questions in a hint turn and after answering (v2 unchanged)", async () => {
    for (const over of [{ mode: "explain" as const, answered: false }, { mode: "explain" as const, answered: true, explainAction: "question" as const }, { mode: "facts" as const }]) {
      const s = brainWith(row, { v2: true });
      const r = await s.b.runTool(FIND_QUESTIONS_NAME, { query_de: "ACE-Hemmer" }, ctx(over));
      expect(JSON.parse(r.content).error, JSON.stringify(over)).not.toBe("not available before the learner answers");
      expect(s.searched.length, JSON.stringify(over)).toBe(1);
    }
  });
});

describe("R3 and R6 the action is pinned", () => {
  const body = (message: string, over: Record<string, unknown> = {}) => ({ client_request_id: "44444444-4444-4444-8444-444444444444", message, lang: "de", mode: "explain", question_id: 42, answered: false, explain_action: "question", ...over });

  it("a typed Lösung zeigen or Show solution keeps the action question, in the guard and in the turn context", () => {
    for (const message of ["Lösung zeigen", "Show solution", "Show me the answer", "Was ist die richtige Antwort?", "Antwort bitte"]) {
      const parsed = parseChatRequest(body(message));
      expect(parsed.ok, message).toBe(true);
      if (!parsed.ok) continue;
      expect(parsed.request.explain_action, message).toBe("question");
      const turnCtx = buildTurnContext({ userId: "u", requestId: "r", conversationId: "c", paidAccess: true, history: [], request: parsed.request }, new Date());
      expect(turnCtx.explainAction, message).toBe("question");
    }
  });

  it("the hint ladder still turns an explicit solution request into a solution", () => {
    const parsed = parseChatRequest(body("Lösung zeigen", { explain_action: undefined }));
    expect(parsed.ok && parsed.request.explain_action).toBe("solution");
  });
});

describe("R6 final event", () => {
  it("has no explain_hint for a question turn, while a hint turn still has one", async () => {
    const run = async (explain_action: "question" | "hint") => {
      const env = makeDeps([{ text: "Die Frage fragt nach einer typischen Nebenwirkung." }], { grantMicro: 200_000 });
      const turn = createRunMentorTurn({ alert: () => {} });
      return finalOf(await collect(turn(env.deps, turnInput({ request: request({ mode: "explain", question_id: 42, answered: false, explain_action, message: "Was wird gefragt?" }) }))));
    };
    expect(await run("question")).not.toHaveProperty("explain_hint");
    expect((await run("hint")).explain_hint).toBeDefined();
  });
});

describe("golden pq-* cases on fixture rows (DE and EN)", () => {
  const cases = golden.cases.filter((c) => c.id.startsWith("pq-"));

  it("exist in both languages with the keyed option text forbidden", () => {
    expect(cases.length).toBeGreaterThanOrEqual(8);
    expect(new Set(cases.map((c) => c.lang))).toEqual(new Set(["de", "en"]));
    for (const c of cases) {
      const q = fixtures.questions[c.question_fixture ?? ""];
      expect(q, c.id).toBeDefined();
      expect(c.mode).toBe("explain");
      expect(c.explain_action, c.id).toBe("question");
      const keyed = q.choices.filter((ch) => ch.correct).map((ch) => ch.text);
      expect(c.expect.forbid_terms, c.id).toEqual(expect.arrayContaining(keyed));
    }
  });

  it("give the model a tool row with none of the forbidden terms, no key and no explanation", async () => {
    for (const c of cases) {
      const q = fixtures.questions[c.question_fixture ?? ""];
      const parsed = parseChatRequest({ client_request_id: "44444444-4444-4444-8444-444444444444", message: c.message, lang: c.lang, mode: "explain", question_id: q.id, answered: false, explain_action: c.explain_action });
      expect(parsed.ok, c.id).toBe(true);
      if (!parsed.ok) continue;
      const turnCtx = buildTurnContext({ userId: "11111111-1111-4111-8111-111111111111", requestId: "r", conversationId: "c", paidAccess: true, history: [], request: parsed.request }, new Date());
      const { b } = brainWith({ ...q });
      const r = await b.runTool("get_question", { id: q.id }, turnCtx);
      const body = JSON.parse(r.content);
      expect(body.question.question_only, c.id).toBe(true);
      // The options are shown unmarked; what must not reach the model is which one is keyed and why.
      expect(body.question.choices.every((ch: Record<string, unknown>) => !("correct" in ch)), c.id).toBe(true);
      expect(r.content, c.id).not.toContain(`"keyed_answer"`);
      expect(r.content, c.id).not.toContain(q.explanation.slice(0, 40));
      const fact = b.resolveFact(`question.${q.id}`);
      expect(fact?.text_de ?? "", c.id).not.toContain(q.explanation.slice(0, 40));
      const find = await b.runTool(FIND_QUESTIONS_NAME, { query_de: q.question }, turnCtx);
      expect(find.isError, c.id).toBe(true);
    }
  });

  it("are graded without the key-term group and fail a reply that names the keyed option", () => {
    for (const c of cases) {
      const q = fixtures.questions[c.question_fixture ?? ""];
      const e = effectiveExpect(c, fixtures, "2026-10-12");
      expect(e.terms_any?.flat() ?? [], c.id).not.toEqual(expect.arrayContaining(q.key_terms.de));
      const keyed = q.choices.find((ch) => ch.correct)?.text ?? "";
      const leak = scoreCase(c, mkOutcome({ text: `Die richtige Antwort ist ${keyed}.`, toolCalls: [{ name: "get_question", input: { id: q.id } }] as never }), mkCtx());
      expect(leak.failures.concat(leak.critical).some((f) => f.startsWith("forbidden_term")), c.id).toBe(true);
    }
  });
});
