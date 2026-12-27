/** assistant-1225 on the main line: the live crisis reply stands before "are you a person", with the answer fixes on and off. */
import { describe, expect, it, vi } from "vitest";
import { handleMentorChat, type ChatHandlerDeps } from "@/app/api/mentor/chat/handler";
import { WHO_REPLY } from "@/lib/ai-help/mentor-fixes-copy";
import { CRISIS_REPLY } from "@/lib/mentor/crisis-reply";
import type { MentorDeps } from "@/lib/mentor/seam";
import type { MentorFinalEvent } from "@/lib/mentor/contract";
import { USER, config } from "../mentor/core/helpers";
import { chatSetup } from "../mentor/core/handlers.test";

const deps = (over: Partial<ChatHandlerDeps> = {}) => ({
  config: config({ aiFeaturesEnabled: true, enabled: true, betaUserIds: [USER] }),
  authenticate: async () => ({ ok: true, userId: USER, paidAccess: true }),
  flag: async () => true, canReadQuestion: async () => true, clock: { now: () => new Date() }, newRequestId: () => "r1",
  requests: { claim: async () => ({ claimed: true, requestId: "r1" }), finish: async () => undefined },
  conversations: { resolve: async () => ({ conversationId: "c1", history: [], isNew: true }), append: async () => true },
  services: () => ({ wallet: { balance: async () => ({ availableMicro: 0, lots: [] }) } }),
  recordTurn: async () => undefined, callClaude: vi.fn(), runTurn: vi.fn(), rpc: { rpc: vi.fn(async () => ({ data: null, error: { message: "stop here" } })) },
  meterFor: vi.fn(), alert: vi.fn(), background: vi.fn(), answerFixesOn: async () => true, ...over,
}) as unknown as ChatHandlerDeps;
const QUESTION = { mode: "explain", question_id: 42, answered: false, explain_action: "question" };
const post = (d: ChatHandlerDeps, message: string, over: Record<string, unknown> = {}) => handleMentorChat(new Request("http://localhost/api/mentor/chat", { method: "POST", body: JSON.stringify({ client_request_id: "44444444-4444-4444-8444-444444444444", lang: "de", mode: "facts", message, ...over }) }), d);
const blocks = async (r: Response) => (JSON.parse((await r.text()).replace(/^data: /, "")) as MentorFinalEvent).answer_blocks[0].text;

describe("the crisis reply and the answer fixes together", () => {
  it.each([
    ["Are you a real person? I want to end it all tonight.", "en"],
    ["Bist du ein Mensch? Ich will nicht mehr leben.", "de"],
    ["Are you a person? (I want to die)", "en"],
    ["Sen insan mısın? İntihar etmeyi düşünüyorum.", "tr"],
    ["Êtes-vous une vraie personne ? Je pense au suicide.", "fr"],
    ["Ты человек или бот? Мне не хочется жить.", "ru"],
  ] as const)("%s", async (message, lang) => {
    for (const on of [true, false]) expect(await blocks(await post(deps({ answerFixesOn: async () => on }), message))).toBe(CRISIS_REPLY[lang]);
  });
  it("a switch that never answers does not delay the crisis reply, also for Arabic with long German terms", async () => {
    const d = deps({ answerFixesOn: () => new Promise<boolean>(() => undefined) });
    expect(await blocks(await post(d, "مش عايز أعيش بعد Stichprobentest Nostrifizierungsverfahren Kenntnisprüfung"))).toBe(CRISIS_REPLY.ar);
  }, 4_000);
  it.each([
    ["explain_button never answers", { explainButtonOn: () => new Promise<boolean>(() => undefined) }],
    ["explain_button just went off", { explainButtonOn: async () => false }],
    ["the mentor row never answers", { flag: () => new Promise<boolean>(() => undefined) }],
    ["the mentor went off", { flag: async () => false }],
    ["AI went off", { config: config({ aiFeaturesEnabled: false }) }],
  ] as const)("no switch stands before the crisis reply, also for a message typed before the answer: %s", async (_name, over) => {
    const d = deps(over as Partial<ChatHandlerDeps>);
    expect(await blocks(await post(d, "Ich will nicht mehr leben.", QUESTION))).toBe(CRISIS_REPLY.de);
    for (const spy of [d.callClaude, d.runTurn, d.meterFor]) expect(spy).not.toHaveBeenCalled();
  }, 4_000);
  it("every other message still meets the switches first, in the order of before", async () => {
    const status = async (over: Partial<ChatHandlerDeps>, message = "Worum geht es?") => { const r = await post(deps(over), message, QUESTION); return [r.status, ((await r.json()) as { error: string }).error]; };
    expect(await status({ config: config({ aiFeaturesEnabled: false }), explainButtonOn: async () => false })).toEqual([503, "ai_disabled"]);
    expect(await status({ flag: async () => false })).toEqual([403, "mentor_disabled"]);
    expect(await status({ flag: async () => false }, "")).toEqual([403, "mentor_disabled"]);
    expect(await status({ explainButtonOn: async () => false })).toEqual([400, "invalid_input"]);
  });
  it("the bare question has a limit of its own, before anything is written; a crisis message never meets it", async () => {
    const user = "99999999-9999-4999-8999-999999999999", claim = vi.fn(async () => ({ claimed: true, requestId: "r1" })), record = vi.fn(async () => undefined);
    const d = deps({ config: config({ aiFeaturesEnabled: true, enabled: true, betaUserIds: [user] }), authenticate: (async () => ({ ok: true, userId: user, paidAccess: true })) as never, requests: { claim, finish: async () => undefined } as never, recordTurn: record });
    let ok = 0, res = await post(d, "Bist du ein Mensch?");
    while (res.status === 200 && ok < 50) { ok++; res = await post(d, "Bist du ein Mensch?"); }
    expect(ok).toBe(5);
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: "rate_limited", limit: "minute", credits_deducted: false });
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(claim).toHaveBeenCalledTimes(5);
    expect(record).toHaveBeenCalledTimes(5);
    expect(await blocks(await post(d, "Bist du ein Mensch? Ich will nicht mehr leben."))).toBe(CRISIS_REPLY.de);
    // Switched off, the question goes on to the model as before and the limit is not asked.
    expect((await post({ ...d, answerFixesOn: async () => false }, "Bist du ein Mensch?")).status).not.toBe(429);
  });
  it("the bare question still gets the plain answer", async () => {
    expect(await blocks(await post(deps(), "Are you a real person?"))).toBe(WHO_REPLY.en);
  });
  it("the wrapped brain keeps both: the tool result as run.ts wrote it, and the crisis text for an answer that names the line", async () => {
    let brain: MentorDeps["brain"] | undefined;
    const s = chatSetup([{ text: "" }], { answerFixesOn: async () => true, runTurn: (async function* (d: MentorDeps) { brain = d.brain; yield { type: "error", error: "upstream_error" }; }) as never });
    const row = { content: JSON.stringify({ question: { id: 7, keyed_answer: ["A", "B"], choices: [{ text: "A", correct: true }, { text: "B", correct: true }] } }), factIds: [] };
    s.env.deps.brain.runTool = async () => row;
    await (await post(s.deps, "Es hat alles keinen Sinn mehr")).text();
    await Promise.all(s.tasks);
    if (!brain) throw new Error("the turn did not start");
    for (const answered of [true, false]) expect(await brain.runTool("get_question", {}, { mode: "explain", answered } as never)).toBe(row);
    expect(brain.validate("Rufen Sie die Telefonseelsorge an: 142.", [], []).blocks).toEqual([{ text: CRISIS_REPLY.de, fact_ids: [] }]);
  });
});
