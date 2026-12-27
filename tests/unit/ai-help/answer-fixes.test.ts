/** assistant-1225, SPEC section 6 (`ai_answer_fixes`, M1 to M5) and the next model of translate and notes (section 7). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { AI_CHAT_COPY } from "@/components/ai-chat-copy";
import { createFakeSupabase, type FakeCall } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({ sb: null as unknown, callClaude: vi.fn(), flags: {} as Record<string, boolean> }));
vi.mock("@/lib/auth-guard", () => ({
  requireUser: vi.fn(async () => ({ userId: "11111111-1111-4111-8111-111111111111", tier: "pro", role: "user", tierExpiresAt: null })),
  isFreeAccess: () => false,
  isPaidAccess: () => true,
}));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.sb }));
vi.mock("@/lib/admin/flags", () => ({ flag: async (k: string) => h.flags[k] === true }));
vi.mock("@/lib/free-access", () => ({ canFreeUserReadQuestion: vi.fn(async () => true), logFreeCapHit: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ allowed: true, retryAfterSec: 0 }), rateKey: () => "k", rateLimitHeaders: () => ({}) }));
vi.mock("@/lib/sentry-capture", () => ({ addBreadcrumb: vi.fn(), captureServerError: vi.fn(), captureServerWarning: vi.fn() }));
vi.mock("@/lib/ai/anthropic", async (orig) => ({ ...(await orig<typeof import("@/lib/ai/anthropic")>()), callClaude: h.callClaude }));

vi.hoisted(() => { process.env.AI_FEATURES_ENABLED = "true"; process.env.AI_PROVIDER_MODE = "auto"; });
import { POST as chatPOST } from "@/app/api/ai-chat/route";
import { POST as translatePOST } from "@/app/api/translate/route";
import { POST as notesPOST } from "@/app/api/notes/transform/route";
import { AiTimeout } from "@/lib/ai/anthropic";
import { buildLegacyExplainPrompt } from "@/lib/ai/legacy-explain-prompt";
import { effectiveAnswerLang, learnerMessageLang } from "@/lib/mentor/answer-language";

const USAGE = { input_tokens: 350, output_tokens: 250, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null };
const reply = (text: string, stop_reason = "end_turn") => ({ text, blocks: [], toolUses: [], usage: USAGE, stop_reason, model: "m", request_id: "r" });
const MULTI = {
  id: 42, question: "Welche Befunde passen?", answer: "Hypoalbuminämie", topic: "Nephrologie", exam_type: "kenntnispruefung", explanation: "Proteinurie über 3,5 g am Tag, das ist der Verlust von Eiweiß.",
  ai_explanation: null, ai_explanation_lang: null, key_revision: 1, image_url: null, distractors: null as unknown,
  choices: [{ text: "Hypoalbuminämie", correct: true }, { text: "Ödeme", correct: true }, { text: "Polyglobulie", correct: false }] as unknown,
};
let row: Record<string, unknown> = MULTI;
let calls: FakeCall[] = [];
beforeEach(() => {
  row = MULTI;
  h.flags = { ai_answer_fixes: true };
  h.callClaude.mockReset();
  h.callClaude.mockResolvedValue(reply("**TL;DR** Das ist die Erklärung."));
  const fake = createFakeSupabase((c) => {
    if (c.table === "rpc:ai_quota_take") return { data: { ok: true, used: 1 } };
    if (c.table === "rpc:ai_legacy_cost_month") return { data: 0 };
    if (c.table === "rpc:ai_spend_month_split") return { data: { mentor_micro: 0, legacy_micro: 0 } };
    if (c.table === "rpc:ai_spend_cap") return { data: 50_000_000 };
    if (c.table === "rpc:cache_question_translation_if_current") return { data: true };
    if (c.table === "questions" && c.op === "select") return { data: row };
    if (c.table === "notes" && c.op === "insert") return { data: { id: "n1" } };
    return {};
  });
  h.sb = fake.sb;
  calls = fake.calls;
  for (const [k, v] of Object.entries({
    ANTHROPIC_API_KEY: "k", OPENAI_API_KEY: "", AI_FEATURES_ENABLED: "true", AI_PROVIDER_MODE: "auto", AI_PRIMARY_MODEL: "claude-haiku-5-5", ANTHROPIC_MODEL: "",
    AI_FALLBACK_MODEL: "claude-sonnet-5-5", OPENAI_MODEL: "", ANTHROPIC_TRANSLATE_MODEL: "", OPENAI_TRANSLATE_MODEL: "", ANTHROPIC_NOTES_MODEL: "",
    AI_MODEL_NEXT_EXPLAIN: "", AI_MODEL_NEXT_TRANSLATE: "", AI_MODEL_NEXT_NOTES: "", AI_MODEL_NEXT_TRANSLATE_LANGS: "",
  })) vi.stubEnv(k, v);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const req = (path: string, body: unknown) => new NextRequest(`http://localhost${path}`, { method: "POST", body: JSON.stringify(body) });
const arg = (n = 0) => h.callClaude.mock.calls[n][0] as { model: string; timeoutMs: number; system: { text: string }[]; messages: { content: string }[] };
const models = () => h.callClaude.mock.calls.map((c) => (c[0] as { model: string }).model);
const stored = () => calls.filter((c) => c.table === "rpc:cache_question_translation_if_current").map((c) => c.payload as Record<string, unknown>);

describe("M1: every right option in the explanation prompt", () => {
  it("lists them all; one right option and the switch off stay as today", () => {
    const fixed = buildLegacyExplainPrompt(MULTI as never, "de", null, { fixes: true });
    expect(fixed).toContain('CORRECT ANSWERS (2, all of them are right): "Hypoalbuminämie", "Ödeme"');
    expect(fixed).not.toContain("CORRECT ANSWER: ");
    const single = { ...MULTI, choices: [{ text: "Hypoalbuminämie", correct: true }, { text: "Ikterus", correct: false }] };
    expect(buildLegacyExplainPrompt(single as never, "de", null, { fixes: true })).toBe(buildLegacyExplainPrompt(single as never, "de"));
    expect(buildLegacyExplainPrompt(MULTI as never, "de")).toContain("CORRECT ANSWER: Hypoalbuminämie\n");
  });
  it("reaches the model through ai-chat", async () => {
    await chatPOST(req("/api/ai-chat", { questionId: 42, lang: "de", messages: [{ role: "user", content: AI_CHAT_COPY.de.firstPrompt }] }));
    expect(arg().system[0].text).toContain("CORRECT ANSWERS (2");
  });
  it("and the note made from a question", async () => {
    h.callClaude.mockResolvedValue(reply(JSON.stringify({ notes: [{ title: "T", blocks: [{ type: "keyfact", text: "Das ist es." }] }] })));
    await notesPOST(req("/api/notes/transform", { kind: "question", source_ref: { question_id: 42 } }));
    expect(arg().messages[0].content).toContain("Answers (all of them are right): Hypoalbuminämie; Ödeme\n");
    h.callClaude.mockClear();
    h.flags = {};
    await notesPOST(req("/api/notes/transform", { kind: "question", source_ref: { question_id: 42 } }));
    expect(arg().messages[0].content).toContain("Answer: Hypoalbuminämie\n");
  });
});

describe("M2: an open question is not asked for the other options", () => {
  const open = { ...MULTI, choices: null };
  it("drops that section and says so", () => {
    const p = buildLegacyExplainPrompt(open as never, "de", null, { fixes: true });
    expect(p).not.toContain("Warum die anderen falsch sind");
    expect(p).toMatch(/open question without answer choices/);
    expect(p).toContain("CORRECT ANSWER: Hypoalbuminämie");
    expect(buildLegacyExplainPrompt(open as never, "de")).toContain("Warum die anderen falsch sind");
  });
  it("a question with stored distractors is not open: its options are listed", () => {
    const p = buildLegacyExplainPrompt({ ...open, distractors: ["A", "B", "C"] } as never, "de", null, { fixes: true });
    expect(p).toContain("Warum die anderen falsch sind");
    expect(p).toContain('- "Hypoalbuminämie" (CORRECT)\n- "A"\n- "B"\n- "C"');
  });
});

describe("M3: Arabic with German terms is Arabic", () => {
  const wide = (m: string) => learnerMessageLang(m, { ignoreTerms: true });
  it("counts words and ignores the German terms", () => {
    for (const m of [
      "ليه Nephrotisches Syndrom مش Glomerulonephritis؟",
      "إيه الفرق بين Herzinsuffizienz mit reduzierter Ejektionsfraktion و Herzinsuffizienz mit erhaltener Ejektionsfraktion؟",
      "ليه Metoprolol؟",
      "مرحبا",
    ]) expect(wide(m), m).toBe("ar");
    expect(learnerMessageLang("ليه Nephrotisches Syndrom مش Glomerulonephritis؟")).toBeNull();
  });
  it("a German or English message about an Arabic word stays what it is", () => {
    for (const m of ["Was bedeutet السكري auf Deutsch?", "Erkläre bitte مرض السكري", "What does مرض السكري mean?", "Please explain السكري", "Metoprolol", "Warum ist das falsch?", "", "123"]) expect(wide(m), m).toBeNull();
    expect(wide(7 as never)).toBeNull();
  });
  it("ai-chat answers such a message in Arabic only with the switch on", async () => {
    const body = { questionId: 42, lang: "de", messages: [{ role: "user", content: "ليه Nephrotisches Syndrom مش Glomerulonephritis؟" }] };
    await chatPOST(req("/api/ai-chat", body));
    expect(arg().system[0].text).toContain("ANSWER LANGUAGE: Arabic.");
    h.flags = {};
    await chatPOST(req("/api/ai-chat", body));
    expect(arg(1).system[0].text).not.toContain("ANSWER LANGUAGE: Arabic.");
  });
  it("effectiveAnswerLang takes the same option", () => {
    expect(effectiveAnswerLang("ليه Nephrotisches Syndrom مش Glomerulonephritis؟", "de")).toBe("de");
    expect(effectiveAnswerLang("ليه Nephrotisches Syndrom مش Glomerulonephritis؟", "de", { ignoreTerms: true })).toBe("ar");
  });
});

const translate = (lang = "en") => translatePOST(req("/api/translate", { questionId: 42, lang, field: "explanation" }));
const EN = "Proteinuria above 3.5 g a day, that is the loss of protein.";

describe("M4: a translation cut at the length limit", () => {
  it("is not stored or shown: the second model answers", async () => {
    h.callClaude.mockResolvedValueOnce(reply("Proteinuria above 3.5 g a day, that is", "max_tokens")).mockResolvedValueOnce(reply(EN));
    const res = await translate();
    expect((await res.json()).translatedText).toBe(EN);
    expect(models()).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5"]);
    expect(stored().map((r) => r.p_translated_text)).toEqual([EN]);
  });
  it("both cut: the usual error, nothing stored", async () => {
    h.callClaude.mockResolvedValue(reply("Proteinuria above 3.5 g a day, that is", "max_tokens"));
    expect((await translate()).status).toBe(503);
    expect(stored()).toEqual([]);
  });
  it("the OpenAI slot: finish_reason length counts as cut", async () => {
    vi.stubEnv("AI_FALLBACK_MODEL", "gpt-4o-mini");
    vi.stubEnv("OPENAI_API_KEY", "k");
    h.callClaude.mockResolvedValue(reply("Proteinuria above 3.5 g a day, that is", "max_tokens"));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "Proteinuria above 3.5 g a" }, finish_reason: "length" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))));
    expect((await translate()).status).toBe(503);
  });
});

describe("the next model of translate", () => {
  beforeEach(() => { h.flags = { ai_model_translate: true }; h.callClaude.mockResolvedValue(reply("بروتين في البول أكتر من 3.5 جرام في اليوم")); });
  it("only for the listed languages; the stored row names the model", async () => {
    expect((await (await translate("ar")).json()).sourceModel).toBe("claude-sonnet-5-6");
    expect(stored()[0]).toMatchObject({ p_source_model: "claude-sonnet-5-6" });
    h.callClaude.mockResolvedValue(reply(EN));
    await translate("en");
    expect(models()).toEqual(["claude-sonnet-5-6", "claude-haiku-5-5"]);
  });
  it("today's model is the second try, never a third call", async () => {
    vi.stubEnv("AI_FALLBACK_MODEL", "gpt-4o-mini");
    vi.stubEnv("OPENAI_API_KEY", "k");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    h.callClaude.mockRejectedValue(new AiTimeout("slow", { usage: null, request_id: null }));
    expect((await translate("ar")).status).toBe(503);
    expect(models()).toEqual(["claude-sonnet-5-6", "claude-haiku-5-5"]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

const note = (text: string) => reply(JSON.stringify({ notes: [{ title: "Nephrotisches Syndrom", blocks: [{ type: "keyfact", text }], tags: ["niere"] }] }));
const GERMAN = "Das ist der Verlust von Eiweiß und die Folge ist ein Ödem, weil der Druck nicht mehr reicht.";
const ENGLISH = "This is the loss of protein and the result is oedema, because the pressure is not enough.";
const savedNotes = () => calls.filter((c) => c.table === "notes" && c.op === "insert").map((c) => c.payload as { content: unknown; metadata: Record<string, unknown> });
const makeNote = (lang: string | undefined = "en") => notesPOST(req("/api/notes/transform", { kind: "user_note", text: "Verlust von Eiweiß im Urin", ...(lang ? { lang } : {}) }));

describe("M5: a study note in the wrong language", () => {
  it("is asked for once more with the language named", async () => {
    h.callClaude.mockResolvedValueOnce(note(GERMAN)).mockResolvedValueOnce(note(ENGLISH));
    expect((await makeNote()).status).toBe(201);
    expect(models()).toEqual(["claude-haiku-5-5", "claude-haiku-5-5"]);
    expect(arg(1).messages[0].content).toMatch(/written in German.*English/s);
    expect(JSON.stringify(savedNotes()[0].content)).toContain("loss of protein");
    expect(calls.filter((c) => c.table === "rpc:ai_quota_take")).toHaveLength(1);
  });
  it("still wrong: the second model of the slot, and the note names the model that wrote it", async () => {
    h.callClaude.mockResolvedValueOnce(note(GERMAN)).mockResolvedValueOnce(note(GERMAN)).mockResolvedValueOnce(note(ENGLISH));
    await makeNote();
    expect(models()).toEqual(["claude-haiku-5-5", "claude-haiku-5-5", "claude-sonnet-5-5"]);
    expect(savedNotes()[0].metadata.source_model).toBe("claude-sonnet-5-5");
  });
  it("wrong three times: the first note is kept, never lost", async () => {
    h.callClaude.mockResolvedValue(note(GERMAN));
    expect((await makeNote()).status).toBe(201);
    expect(models()).toHaveLength(3);
    expect(savedNotes()).toHaveLength(1);
    expect(savedNotes()[0].metadata.source_model).toBe("claude-haiku-5-5");
  });
  it("a failed or unreadable second answer also keeps the first note", async () => {
    h.callClaude.mockResolvedValueOnce(note(GERMAN)).mockRejectedValue(new AiTimeout("slow", { usage: null, request_id: null }));
    expect((await makeNote()).status).toBe(201);
    expect(JSON.stringify(savedNotes()[0].content)).toContain("Verlust von Eiweiß");
  });
  it("a note in the right language, a German note and a note without a chosen language take one call", async () => {
    h.callClaude.mockResolvedValue(note(ENGLISH));
    await makeNote("en");
    h.callClaude.mockResolvedValue(note(GERMAN));
    await makeNote("de");
    await makeNote("");
    expect(h.callClaude).toHaveBeenCalledTimes(3);
  });
  it("Serbian: a German or English note is wrong, Serbian prose is not", async () => {
    h.callClaude.mockResolvedValueOnce(note(GERMAN)).mockResolvedValueOnce(note("To je gubitak proteina, a posledica je otok, jer pritisak više nije dovoljan."));
    await makeNote("sr");
    expect(h.callClaude).toHaveBeenCalledTimes(2);
  });
  it("stays inside the function's time: no further call when too little is left", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    h.callClaude.mockImplementation(async () => { now += 24_000; return note(GERMAN); });
    await makeNote();
    expect(h.callClaude.mock.calls.map((c) => (c[0] as { timeoutMs: number }).timeoutMs)).toEqual([25_000, 16_000]); // review 1, finding 9: the last call ends at 40 s
    vi.restoreAllMocks();
  });
});

describe("the next model of notes", () => {
  it("writes the note and is named on it; the slot, else today's model, is the second one", async () => {
    h.flags = { ai_model_notes: true };
    h.callClaude.mockResolvedValue(note(ENGLISH));
    await makeNote();
    expect(models()).toEqual(["claude-sonnet-5-6"]);
    expect(savedNotes()[0].metadata.source_model).toBe("claude-sonnet-5-6");
    h.flags = { ai_model_notes: true, ai_answer_fixes: true };
    vi.stubEnv("AI_FALLBACK_MODEL", "claude-sonnet-5-6");
    h.callClaude.mockClear();
    h.callClaude.mockResolvedValue(note(GERMAN));
    await makeNote();
    expect(models()).toEqual(["claude-sonnet-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"]);
  });
  it("review 1, finding 8: when it is down or too slow, today's model writes the note; a refusal is not sent on", async () => {
    h.flags = { ai_model_notes: true };
    h.callClaude.mockRejectedValueOnce(new AiTimeout("slow", { usage: null, request_id: null })).mockResolvedValue(note(ENGLISH));
    expect((await makeNote()).status).toBe(201);
    expect(models()).toEqual(["claude-sonnet-5-6", "claude-haiku-5-5"]);
    expect(JSON.stringify(savedNotes()[0].content)).toContain("loss of protein");
    expect(savedNotes()[0].metadata.source_model).toBe("claude-haiku-5-5");
    h.flags = {};
    h.callClaude.mockClear();
    h.callClaude.mockRejectedValue(new AiTimeout("slow", { usage: null, request_id: null }));
    await makeNote();
    expect(models()).toEqual(["claude-haiku-5-5"]);
  });
  it("review 1, finding 9: every further call ends before the browser gives up at 45 s", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    h.flags = { ai_model_notes: true, ai_answer_fixes: true };
    const ends: number[] = [];
    h.callClaude.mockImplementation(async (c: { timeoutMs: number }) => { ends.push(now - 1_000_000 + c.timeoutMs); now += 12_000; return note(GERMAN); });
    await makeNote();
    expect(ends.length).toBeGreaterThan(1);
    expect(Math.max(...ends)).toBeLessThanOrEqual(40_000);
    vi.restoreAllMocks();
  });
  it("review 2, finding 4: the JSON repair behind a failed next model also ends before the browser gives up", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    h.flags = { ai_model_notes: true };
    const ends: number[] = [];
    let n = 0;
    h.callClaude.mockImplementation(async (c: { timeoutMs: number }) => {
      ends.push(now - 1_000_000 + c.timeoutMs);
      now += n === 0 ? 15_000 : 8_000;
      if (n++ === 0) throw new AiTimeout("slow", { usage: null, request_id: null });
      return reply("no json here");
    });
    expect((await makeNote()).status).toBe(201);
    expect(models()).toEqual(["claude-sonnet-5-6", "claude-haiku-5-5", "claude-haiku-5-5"]);
    expect(Math.max(...ends)).toBeLessThanOrEqual(40_000);
    vi.restoreAllMocks();
  });
});
