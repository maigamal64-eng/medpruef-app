/**
 * assistant-1225, SPEC section 2 and acceptance 1: with every switch off the requests that reach the
 * model are today's, byte for byte. The hashes were recorded on 96a45a0f2, before any of this work.
 */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { AI_CHAT_COPY } from "@/components/ai-chat-copy";
import { createFakeSupabase, type FakeCall } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({ sb: null as unknown, callClaude: vi.fn() }));
vi.mock("@/lib/auth-guard", () => ({
  requireUser: vi.fn(async () => ({ userId: "11111111-1111-4111-8111-111111111111", tier: "pro", role: "user", tierExpiresAt: null })),
  isFreeAccess: () => false,
  isPaidAccess: () => true,
}));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => h.sb }));
vi.mock("@/lib/free-access", () => ({ canFreeUserReadQuestion: vi.fn(async () => true), logFreeCapHit: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ allowed: true, retryAfterSec: 0 }), rateKey: () => "k", rateLimitHeaders: () => ({}) }));
vi.mock("@/lib/sentry-capture", () => ({ addBreadcrumb: vi.fn(), captureServerError: vi.fn(), captureServerWarning: vi.fn() }));
vi.mock("@/lib/ai/anthropic", async (orig) => ({ ...(await orig<typeof import("@/lib/ai/anthropic")>()), callClaude: h.callClaude }));

const USAGE = { input_tokens: 350, output_tokens: 250, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null };
const reply = (text: string) => ({ text, blocks: [], toolUses: [], usage: USAGE, stop_reason: "end_turn", model: "m", request_id: "r" });

const MULTI = {
  id: 42, question: "Welche Befunde passen zum nephrotischen Syndrom?", answer: "Hypoalbuminämie", topic: "Nephrologie", exam_type: "kenntnispruefung",
  explanation: "Proteinurie über 3,5 g am Tag, Hypoalbuminämie, Ödeme.", ai_explanation: null, ai_explanation_lang: null, key_revision: 1, image_url: null,
  choices: [{ text: "Hypoalbuminämie", correct: true }, { text: "Ödeme", correct: true }, { text: "Polyglobulie", correct: false }],
};
const OPEN = { ...MULTI, question: "Nennen Sie die Dosis von Metoprolol.", answer: "47,5 mg", explanation: null, choices: null };

let columns: string[] = [];
function world(row: Record<string, unknown>) {
  columns = [];
  h.sb = createFakeSupabase((c: FakeCall) => {
    if (c.table === "rpc:ai_quota_take") return { data: { ok: true, used: 1 } };
    if (c.table === "rpc:ai_legacy_cost_month") return { data: 0 };
    if (c.table === "rpc:ai_spend_month_split") return { data: { mentor_micro: 0, legacy_micro: 0 } };
    if (c.table === "rpc:ai_spend_cap") return { data: 50_000_000 };
    if (c.table === "rpc:cache_question_translation_if_current") return { data: true };
    if (c.table === "questions" && c.op === "select") { columns.push(String(c.columns)); return { data: row }; }
    if (c.table === "notes" && c.op === "insert") return { data: { id: "n1" } };
    return {};
  }).sb;
}
const req = (path: string, body: unknown) => new NextRequest(`http://localhost${path}`, { method: "POST", body: JSON.stringify(body) });
const sent = () => createHash("sha256").update(JSON.stringify(h.callClaude.mock.calls.map((c) => c[0]))).digest("hex").slice(0, 16);

beforeEach(() => {
  h.callClaude.mockReset();
  h.callClaude.mockResolvedValue(reply("**TL;DR** Das ist die Erklärung der Frage und sie ist lang genug."));
  for (const [k, v] of Object.entries({
    ANTHROPIC_API_KEY: "k", OPENAI_API_KEY: "", AI_FEATURES_ENABLED: "true", AI_PROVIDER_MODE: "auto", AI_PRIMARY_MODEL: "claude-haiku-5-5", ANTHROPIC_MODEL: "",
    AI_FALLBACK_MODEL: "claude-sonnet-5-5", OPENAI_MODEL: "", ANTHROPIC_TRANSLATE_MODEL: "", OPENAI_TRANSLATE_MODEL: "", ANTHROPIC_NOTES_MODEL: "",
  })) vi.stubEnv(k, v);
});
afterEach(() => vi.unstubAllEnvs());

describe("switches off: the model gets today's request", () => {
  const chat = async (row: Record<string, unknown>, body: Record<string, unknown>) => {
    world(row);
    const { POST } = await import("@/app/api/ai-chat/route");
    const res = await POST(req("/api/ai-chat", { questionId: 42, lang: "de", messages: [{ role: "user", content: AI_CHAT_COPY.de.firstPrompt }], ...body }));
    expect(res.status).toBe(200);
    return sent();
  };
  it("ai-chat, several right options, first explanation", async () => {
    expect(await chat(MULTI, {})).toMatchInlineSnapshot(`"e36ee64802feff2e"`);
    expect(columns).toEqual(["question, answer, explanation, topic, choices, ai_explanation, ai_explanation_lang, key_revision"]);
  });
  it("ai-chat, open question, English", async () => {
    expect(await chat(OPEN, { lang: "en" })).toMatchInlineSnapshot(`"2012cf8a07c7db42"`);
  });
  it("ai-chat, a follow up in Arabic with long German terms", async () => {
    expect(await chat(MULTI, { messages: [{ role: "assistant", content: "Erklärung" }, { role: "user", content: "ليه Nephrotisches Syndrom مش Glomerulonephritis؟" }] })).toMatchInlineSnapshot(`"11d3230ff00d5784"`);
  });
  it("ai-chat ignores the help object", async () => {
    const plain = await chat(MULTI, {});
    h.callClaude.mockClear();
    expect(await chat(MULTI, { help: { kind: "why", selected: ["Polyglobulie"] } })).toBe(plain);
  });
  it("translate", async () => {
    world(MULTI);
    h.callClaude.mockResolvedValue({ ...reply("Proteinuria over 3.5 g a day, hypoalbuminaemia, oedema."), stop_reason: "max_tokens" });
    const { POST } = await import("@/app/api/translate/route");
    // Today a reply cut at the limit is stored like any other (fault M4).
    expect((await POST(req("/api/translate", { questionId: 42, lang: "ar", field: "explanation" }))).status).toBe(200);
    expect(sent()).toMatchInlineSnapshot(`"586a450d66976bf4"`);
  });
  it("notes from a question, another note language", async () => {
    world(MULTI);
    h.callClaude.mockResolvedValue(reply(JSON.stringify({ notes: [{ title: "Nephrotisches Syndrom", blocks: [{ type: "keyfact", text: "Das ist der Verlust von Eiweiß und die Folge ist ein Ödem, weil der Druck nicht mehr reicht." }], tags: ["niere"] }] })));
    const { POST } = await import("@/app/api/notes/transform/route");
    expect((await POST(req("/api/notes/transform", { kind: "question", source_ref: { question_id: 42 }, lang: "en" }))).status).toBe(201);
    expect(h.callClaude).toHaveBeenCalledTimes(1);
    expect(sent()).toMatchInlineSnapshot(`"e5b18464d8a52c68"`);
    expect(columns).toEqual(["id, question, answer, explanation, ai_explanation, topic, exam_type, image_url"]);
  });
});
