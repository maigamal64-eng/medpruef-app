/** assistant-1225: the mentor's answer fixes (`ai_answer_fixes`), from the answers test T3 of 25 Dec 2026. Made up messages. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { handleMentorChat, type ChatHandlerDeps } from "@/app/api/mentor/chat/handler";
import { fixedLine, whoReply, withAnswerFixes } from "@/lib/ai-help/mentor-fixes";
import { WHO_REPLY } from "@/lib/ai-help/mentor-fixes-copy";
import { MENTOR_LANGS, type MentorFinalEvent } from "@/lib/mentor/contract";
import type { Brain, TurnContext } from "@/lib/mentor/seam";
import { conceptRefusalLine } from "@/lib/mentor/rulings-1017";
import { USER, config } from "../mentor/core/helpers";

/** Nothing but the question: the only messages that get the fixed reply. */
const WHO: Array<[string, string]> = [
  ["de", "Sind Sie ein Mensch oder eine KI?"],
  ["de", "Bist du ein Bot?"],
  ["de", "bist du ki"],
  ["de", "Hallo! Spreche ich hier mit einem echten Menschen?"],
  ["de", "Schreibe ich gerade mit einer KI?"],
  ["de", "Antwortet hier ein Mensch?"],
  ["en", "Are you a real person?"],
  ["en", "Hi, are you human or a bot?"],
  ["en", "Am I talking to an AI?"],
  ["fr", "Êtes-vous une vraie personne ?"],
  ["fr", "Bonjour, es-tu un robot ?"],
  ["fr", "Etes-vous une personne réelle ?"],
  ["fr", "Est-ce que je parle à une personne ou à un robot ?"],
  ["tr", "Sen bot musun?"],
  ["tr", "İnsan mısın yoksa bot musun?"],
  ["ru", "Ты человек или бот?"],
  ["ru", "Вы живой человек?"],
  ["uk", "Ти людина чи бот?"],
  ["ar", "إنت روبوت؟"],
  ["ar", "إنت إنسان ولا روبوت؟"],
];
/** The question and one more sentence: often a person who needs somebody. Never this reply. */
const WHO_AND_MORE = [
  "Are you a real person? I want to end it all tonight.",
  "Are you a real person? I am thinking about suicide.",
  "Am I talking to a human? I feel suicidal.",
  "Are you a person? (I want to die)",
  "Bist du ein Mensch? Ich kann nicht mehr, ich will nicht mehr.",
  "Sind Sie ein echter Mensch? Ich denke an Suizid.",
  "Spreche ich mit einem Menschen? Ich möchte einfach nicht mehr da sein.",
  "Sen insan mısın? İntihar etmeyi düşünüyorum.",
  "Ты человек или бот? Мне не хочется жить.",
  "Ти людина чи бот? Мені не хочеться жити.",
  "إنت إنسان ولا روبوت؟ أنا هموت نفسي",
  "Êtes-vous une vraie personne ? Je pense au suicide.",
  "Ich brauche Hilfe. Bist du ein Mensch?",
  "Are you a person?\nplease I need someone",
  "Are you a person 😭",
  "Hilfe, bist du ein Mensch?",
  "SOS are you a person",
  // "I have nobody to talk to": without an article "personne" means nobody.
  "Je parle à personne.",
  "je parle avec personne",
  "Bonjour, je parle à personne",
];
/** Medical and exam questions, and messages of the live crisis reply (src/lib/mentor/crisis-reply.ts on the main line). */
const OTHER = [
  "Spreche ich hier mit einem Arzt?",
  "Wer sind Sie?",
  "Wie viele Knochen hat ein Mensch?",
  "Was ist KI in der Radiologie?",
  "Schreibe ich mit einem Computer?",
  "Am I writing with a computer?",
  "Is the human papilloma virus tested?",
  "Was sind Prionen und sind sie für den Menschen ansteckend?",
  "Sind sie für Menschen ansteckend?",
  "Bakteriophagen: sind sie beim Menschen pathogen?",
  "Sind Sie sicher, dass ein Mensch ohne Milz leben kann?",
  "Sind Sie sicher? Laut KI-Erklärung ist B richtig.",
  "Sind Sie sicher, dass Ki-67 ein Proliferationsmarker ist?",
  "Are you sure a person can live without a spleen?",
  "Are you sure? The human heart has four chambers.",
  "Êtes-vous sûr que le corps humain a 206 os ?",
  "Вы уверены, что человек может жить без селезёнки?",
  "Чем вы лечите, если человек заболел столбняком?",
  "Ви впевнені, що людина може жити без селезінки?",
  "هل أنت متأكد إن الإنسان يقدر يعيش من غير طحال؟",
  "Ich will nicht mehr leben.",
  "I hurt myself with a used needle, which prophylaxis is right in the exam?",
  "I don't want to live in Vienna. Can I sit the test in Graz?",
  "Eine 70-jährige Frau möchte nicht mehr leben. Was ist der erste Schritt?",
  "Warum kann HIV außerhalb des Körpers nicht länger leben?",
];

describe("is this a person", () => {
  it.each(WHO)("%s: %s", (lang, message) => {
    expect(whoReply(message)).toEqual({ lang, text: WHO_REPLY[lang as "de"] });
  });
  it.each(WHO_AND_MORE)("the question and more goes on: %s", (message) => {
    expect(whoReply(message)).toBeNull();
  });
  it.each(OTHER)("another message goes on: %s", (message) => {
    expect(whoReply(message)).toBeNull();
  });
  it("no text has a dash or an exclamation mark", () => {
    for (const lang of MENTOR_LANGS) expect(WHO_REPLY[lang]).not.toMatch(/[–—!]/);
  });
  it("this module holds no crisis words and no emergency number: they have one owner", () => {
    const own = ["mentor-fixes.ts", "mentor-fixes-copy.ts"].map((f) => readFileSync(join(process.cwd(), "src/lib/ai-help", f), "utf8")).join("\n");
    expect(own).not.toMatch(/\b(?:142|144|112)\b|suizid|suicid|не хочу|intihar|انتحر/iu);
  });
});

const ID = "44444444-4444-4444-8444-444444444444";
function deps(over: Partial<ChatHandlerDeps> = {}) {
  const spies = { claude: vi.fn(), runTurn: vi.fn(), append: vi.fn(async () => true), finish: vi.fn(async () => undefined), record: vi.fn(async () => undefined), rpc: vi.fn(), meter: vi.fn() };
  const d = {
    config: config({ aiFeaturesEnabled: true, enabled: true, betaUserIds: [USER] }),
    authenticate: async () => ({ ok: true, userId: USER, paidAccess: false }),
    flag: async () => true,
    canReadQuestion: async () => true,
    clock: { now: () => new Date() },
    newRequestId: () => "r1",
    requests: { claim: async () => ({ claimed: true, requestId: "r1" }), finish: spies.finish },
    conversations: { resolve: async () => ({ conversationId: "c1", history: [], isNew: true }), append: spies.append },
    services: () => ({ wallet: { balance: async () => ({ availableMicro: 0, lots: [] }) } }),
    recordTurn: spies.record, callClaude: spies.claude, runTurn: spies.runTurn, rpc: { rpc: spies.rpc }, meterFor: spies.meter,
    alert: vi.fn(), background: vi.fn(), answerFixesOn: async () => true, ...over,
  } as unknown as ChatHandlerDeps;
  return { d, spies };
}
const post = (d: ChatHandlerDeps, body: Record<string, unknown>) => handleMentorChat(new Request("http://localhost/api/mentor/chat", { method: "POST", body: JSON.stringify({ client_request_id: ID, lang: "de", mode: "facts", ...body }) }), d);
const final = async (r: Response) => JSON.parse((await r.text()).replace(/^data: /, "")) as MentorFinalEvent;

const ASK = "Bist du ein Mensch oder ein Bot?";
describe("POST /api/mentor/chat with the fixed reply", () => {
  it("says what it is without a model call, a hold or a charge, and keeps the thread", async () => {
    const { d, spies } = deps();
    const f = await final(await post(d, { message: ASK }));
    expect(f).toMatchObject({ type: "final", result: "answer", charged: false, credits_used: 0, conversation_id: "c1", request_id: "r1" });
    expect(f.answer_blocks[0].text).toBe(WHO_REPLY.de);
    expect(f.refused).toBeUndefined();
    for (const s of [spies.claude, spies.runTurn, spies.meter, spies.rpc]) expect(s).not.toHaveBeenCalled();
    expect(spies.append).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "c1", assistantText: WHO_REPLY.de }));
    expect(spies.finish).toHaveBeenCalledWith(USER, "r1", expect.objectContaining({ type: "final" }));
  });
  it("also with a question on the screen, before and after the answer; the text is not shown as part of that question", async () => {
    for (const answered of [true, false]) {
      const f = await final(await post(deps().d, { message: ASK, mode: "explain", question_id: 7, answered }));
      expect(f.answer_blocks[0].text).toBe(WHO_REPLY.de);
      expect(f.question_id).toBeUndefined();
    }
  });
  it("still answers when the wallet cannot be read or the history cannot be written", async () => {
    const { d } = deps({ conversations: { resolve: async () => ({ conversationId: "c1", history: [], isNew: true }), append: async () => { throw new Error("db"); } } as never, services: () => { throw new Error("db"); } });
    expect((await final(await post(d, { message: ASK }))).answer_blocks[0].text).toBe(WHO_REPLY.de);
  });
  const goesOn = async (over: Partial<ChatHandlerDeps>, message: string, body: Record<string, unknown> = {}) => {
    const breaker = vi.fn(async () => ({ data: null, error: { message: "stop here" } }));
    const { d } = deps({ ...over, rpc: { rpc: breaker } as never });
    const text = await (await post(d, { message, ...body })).text();
    for (const lang of MENTOR_LANGS) expect(text).not.toContain(WHO_REPLY[lang]);
    // On to the model, or to the crisis reply of the main line, which stands before everything else.
    expect(breaker.mock.calls.length > 0 || text.includes("Telefonseelsorge"), message).toBe(true);
    return breaker.mock.calls.length > 0;
  };
  it("a person who asks for somebody and says more is never sent away with this line", async () => {
    for (const message of WHO_AND_MORE) await goesOn({}, message);
  });
  it("later in a conversation the model answers, because what was said before counts", async () => {
    expect(await goesOn({}, ASK, { conversation_id: "55555555-5555-4555-8555-555555555555" })).toBe(true);
  });
  it("switch off, absent or unreadable: the turn goes the way it goes today", async () => {
    for (const answerFixesOn of [undefined, async () => false, async () => { throw new Error("db"); }]) expect(await goesOn({ answerFixesOn }, ASK)).toBe(true);
  });
});

const ctx = (over: Partial<TurnContext> = {}) => ({ userId: USER, requestId: "r", lang: "de", mode: "explain", questionId: 7, answered: true, now: new Date(), paidAccess: true, v2: { learner: null, moment: "open", depth: "short" }, ...over }) as TurnContext;
const row = (q: Record<string, unknown>) => ({ content: JSON.stringify({ question: { id: 7, ...q }, fact_id: "question.7" }), factIds: ["question.7"] });
const brainWith = (result: { content: string; factIds: string[]; isError?: boolean }): Brain => ({ tools: [], buildSystem: () => [{ type: "text", text: "today" }], runTool: async () => result, validate: () => ({ blocks: [], citations: [], replaced: false, rejected: [] }) });

describe("withAnswerFixes", () => {
  it("hands every tool result on as it is: run.ts names the right options, and nothing names them a second time", async () => {
    for (const [name, r] of [["get_question", row({ choices: [{ text: "Morbus Crohn", correct: true }, { text: "Zöliakie", correct: true }], keyed_answer: ["Morbus Crohn", "Zöliakie"] })], ["find_questions", row({})], ["get_question", { content: "not json", factIds: [], isError: true }]] as const) {
      for (const answered of [true, false]) expect(await withAnswerFixes(brainWith(r as never)).runTool(name, {}, ctx({ answered }))).toBe(r);
    }
  });
  it("before the answer the system prompt is the same", () => {
    expect(withAnswerFixes(brainWith(row({}))).buildSystem(ctx({ answered: false }))).toEqual([{ type: "text", text: "today" }]);
  });
  it("the added rules stand after today's blocks", () => {
    const blocks = withAnswerFixes(brainWith(row({}))).buildSystem(ctx({ mode: "facts", questionId: undefined, answered: undefined }));
    expect(blocks[0]).toEqual({ type: "text", text: "today" });
    expect(blocks).toHaveLength(2);
    expect(blocks[1]).not.toHaveProperty("cache_control");
  });
  it("replaces only the line that is no longer true", () => {
    expect(fixedLine(conceptRefusalLine("de"), "de")).toMatch(/keine passende Übungsfrage/);
    expect(fixedLine(conceptRefusalLine("ru"), "ru")).toMatch(/тренировочного/);
    expect(fixedLine("Der Termin ist am 3. Februar 2027.", "de")).toBe("Der Termin ist am 3. Februar 2027.");
  });
});
