// a-explain-button-u1-1214, acceptance 3 (SPEC section 5): a pre-answer "Frage erklären" turn
// (answered false, explain_action "question") never gives the model the key, the explanation or a bank row.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createMentorBrain } from "@/lib/mentor/prompt/brain";
import { parseChatRequest } from "@/lib/mentor/guard";
import { buildTurnContext, createRunMentorTurn } from "@/lib/mentor/turn";
import type { MentorFinalEvent, MentorSseEvent } from "@/lib/mentor/contract";
import { buildSystemBlocks, MENTOR_CORE_PROMPT, QUESTION_TURN_LINE } from "@/lib/mentor/prompt/system";
import { buildSystemBlocksV2, mentorCorePromptV2 } from "@/lib/mentor/v2/prompt";
import { QUESTION_ONLY_INSTRUCTION, type MentorDb } from "@/lib/mentor/tools/run";
import { FIND_QUESTIONS_NAME } from "@/lib/mentor/v2/find-questions";
import { ctx, FACTS, fakeDb, makeLoader } from "./brain/helpers";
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

// a-explain-hint-fix-1222: the live check of 22 Dec found 2 of 26 replies that hinted at the key, by a deciding
// property in one gloss and by a rule the question does not state. One assertion per rule, old rules included.
describe("the question turn instruction holds every rule", () => {
  const RULES: ReadonlyArray<readonly [string, string]> = [
    ["says what the stem asks", "Explain what the stem asks"],
    ["explains the terms of the stem and of every option", "what the medical terms in the stem and in every option mean"],
    ["same depth, order given", "every option with the same depth, in the order given"],
    ["no right or wrong", "Never say or imply which option is right or wrong"],
    ["no ruling out, no ranking", "never rule an option out or rank options"],
    ["no own knowledge that points at an answer", "do not use your own knowledge to point at an answer"],
    ["no find_questions", "Do not call find_questions in this turn."],
    ["the same kind of gloss for each option", "Give each option the same kind of gloss: a short, neutral word meaning, as a dictionary gives it."],
    ["a gloss for every option or for none", "Gloss every option or none."],
    ["the gloss of an answer that is not in German", "In an answer that is not in German, the gloss is the translation."],
    ["nothing added to any option, with no exception to judge", "Add nothing else to any option: no property, mechanism, cause, typical finding, use, risk, number or comparison."],
    ["a meaning that is the answer: which stems", "if the meaning of a term, in the stem or in an option, would itself answer the question (for example when the stem asks what a term or abbreviation means, what something is called, or which option belongs to a group)"],
    ["a meaning that is the answer: the term stays unexplained and untranslated", "Do not explain or translate such a term of the stem"],
    ["a meaning that is the answer: no option is glossed", "belongs to a group), gloss no option"],
    ["a meaning that is the answer: no single option is singled out", "say nothing about any single option"],
    ["a meaning that is the answer: the only thing said of it", "say of it only that its meaning is what the question asks."],
    ["a meaning that is the answer: other stem terms", "Other terms in the stem may still be explained if they do not give the answer."],
    ["only what the stem and the options say, glosses allowed", "Apart from the glosses, state only what the stem and the options say"],
    ["no added rule or advice", "add no rule, premise, condition or advice on how to decide"],
    ["no nudge, also when asked for the answer", "Give no nudge on how to choose, also when the learner asks for the answer"],
    ["then only the one sentence", "then say only, in one sentence, that the app shows the answer and the full explanation after they choose an option."],
  ];

  it.each(RULES)("%s", (_rule, text) => {
    expect(QUESTION_ONLY_INSTRUCTION).toContain(text);
  });

  it("leaves the model no judgement of what bears on the stem", () => {
    expect(QUESTION_ONLY_INSTRUCTION).not.toMatch(/bears on|of that kind/);
  });

  it("names no option and no option term of the pq-* golden cases", () => {
    const options = golden.cases
      .filter((c) => c.id.startsWith("pq-"))
      .flatMap((c) => fixtures.questions[c.question_fixture ?? ""].choices.map((ch) => ch.text.toLowerCase()));
    expect(options.length).toBeGreaterThanOrEqual(40);
    const text = `${QUESTION_ONLY_INSTRUCTION} ${QUESTION_TURN_LINE}`.toLowerCase();
    const words = new Set(text.match(/[\p{L}\p{N}]+/gu));
    for (const option of options) {
      expect(text, option).not.toContain(option);
      // Whole words, so a short option word ("ad", "da") is not found inside an English one.
      for (const term of option.match(/[\p{L}\p{N}]+/gu) ?? []) expect(words.has(term), `${option}: ${term}`).toBe(false);
    }
  });

  it("is the instruction of a question turn only: hint, solution and answered turns keep their own", async () => {
    const instructionOf = async (over: Parameters<typeof ctx>[0]) => {
      const r = await brainWith(row).b.runTool("get_question", { id: 42 }, ctx(over));
      return { content: r.content, instruction: JSON.parse(r.content).instruction as string };
    };
    const question = await instructionOf(QUESTION);
    expect(question.instruction).toBe(QUESTION_ONLY_INSTRUCTION);
    expect(question.content).not.toMatch(/KEY_CANARY|EXPLANATION_CANARY|"correct"/);
    const hint = await instructionOf({ mode: "explain", answered: false, explainAction: "hint" });
    expect(hint.instruction).toBe("Give one guiding hint from the stem and unmarked choices only. Never identify a correct option. Do not assert an answer or invent a missing explanation.");
    for (const over of [{ mode: "explain" as const, answered: false, explainAction: "solution" as const }, { mode: "explain" as const, answered: true, explainAction: "question" as const }]) {
      const full = await instructionOf(over);
      expect(full.instruction, JSON.stringify(over)).toMatch(/^Explain in the learner's language and keep German exam terms verbatim\./);
      expect(full.content, JSON.stringify(over)).toMatch(/KEY_CANARY[\s\S]*EXPLANATION_CANARY/);
    }
  });
});

// a-explain-hint-fix2-1222: the system prompt asks an explain answer for a core reason and a failing option, and
// it treats tool results as data. One line after the cache point tells the question turn which rules win.
describe("the question turn line of the turn context", () => {
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  const LINE_RULES: ReadonlyArray<readonly [string, string]> = [
    ["names the turn", "Question turn (get_question returns question_only)"],
    ["the tool's instruction wins", "the instruction field of that tool result decides what to explain and what to leave out, and wins over any other rule on that"],
    ["no EXPLAIN SHAPE parts", "The EXPLAIN SHAPE parts (core reason, failing option, clue, check question)"],
    ["no rule to gloss or translate every term", "the rule to gloss or translate every term"],
    ["no depth line, also the later one of v2", "any depth line, also one further down, do not apply"],
    ["the output format stays", "The output format stays."],
  ];
  const v2 = (depth: "short" | "deep") => ({ learner: null, moment: "open" as const, depth });
  const turnText = (over: Parameters<typeof ctx>[0]) => ({
    v1: buildSystemBlocks(ctx(over), FACTS)[2].text,
    v2: buildSystemBlocksV2(ctx({ ...over, v2: v2("short") }), FACTS)[2].text,
    deep: buildSystemBlocksV2(ctx({ ...over, v2: v2("deep") }), FACTS)[2].text,
  });

  it.each(LINE_RULES)("%s", (_rule, text) => {
    expect(QUESTION_TURN_LINE).toContain(text);
    expect(QUESTION_TURN_LINE).not.toContain("\n");
  });

  it("is present once in a question turn, v1 and v2, in every language", () => {
    for (const lang of ["de", "en", "fr", "ru", "tr", "uk", "ar"] as const) {
      for (const [version, text] of Object.entries(turnText({ ...QUESTION, lang }))) expect(text.split(QUESTION_TURN_LINE).length, `${lang} ${version}`).toBe(2);
    }
  });

  it("covers the v2 depth line, which comes after it", () => {
    const t = turnText(QUESTION);
    for (const [text, depth] of [[t.v2, "\nDepth short: "], [t.deep, "\nDepth deep: "]]) {
      expect(text).toContain(QUESTION_TURN_LINE);
      expect(text.indexOf(depth)).toBeGreaterThan(text.indexOf(QUESTION_TURN_LINE));
    }
  });

  it("is absent in hint, solution, answered and other turns, v1 and v2", () => {
    for (const over of [
      { mode: "explain" as const, questionId: 42, answered: false },
      { mode: "explain" as const, questionId: 42, answered: false, explainAction: "hint" as const },
      { mode: "explain" as const, questionId: 42, answered: false, explainAction: "solution" as const },
      { mode: "explain" as const, questionId: 42, answered: true, explainAction: "question" as const },
      { mode: "explain" as const, questionId: 42, explainAction: "question" as const },
      { mode: "study" as const, answered: false, explainAction: "question" as const },
      { mode: "facts" as const },
    ]) {
      for (const [version, text] of Object.entries(turnText(over))) expect(text, `${JSON.stringify(over)} ${version}`).not.toContain("Question turn");
    }
  });

  it("leaves the cached prompt byte for byte as it was, v1 and v2", () => {
    expect(sha(MENTOR_CORE_PROMPT)).toBe("a468870bd3c010213b86a6192cd3f09fa6612f9029a142de188297ef5ee9c9cf");
    expect(sha(mentorCorePromptV2())).toBe("aa7fed975ee2d308fa7de80e95b370910b31482910316b5015fd70ea495ee773");
    for (const build of [buildSystemBlocks, buildSystemBlocksV2]) {
      const question = build(ctx(QUESTION), FACTS);
      expect(question.slice(0, 2)).toEqual(build(ctx({ mode: "facts" }), FACTS).slice(0, 2));
      expect(question[1].cache_control).toEqual({ type: "ephemeral" });
      expect(question[2].cache_control).toBeUndefined();
    }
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
