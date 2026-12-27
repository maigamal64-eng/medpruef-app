/** assistant-1225: the requests of the help on the card (stored text, personal answer) and the early refresh of the way. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ authFetch: vi.fn(), uid: "u1" as string | null }));
vi.mock("@/lib/authFetch", () => ({ authFetch: h.authFetch }));
vi.mock("@/lib/auth", () => ({ getStoredSession: () => (h.uid ? { user: { id: h.uid } } : null), getSessionToken: () => null }));
vi.mock("@/lib/tracker", () => ({ trackEvent: vi.fn() }));
vi.mock("@/components/ExplanationTranslator", () => ({ readExplainLang: () => "ru" }));

import { cardThread, languageSources, postHelp, readStoredText } from "@/components/ai-help/help-client";
import { aiHelpCacheKey, refreshAiHelp } from "@/lib/ai-help/useAiHelp";
import { AI_CLIENT_TIMEOUT_MS } from "@/lib/ai-chat-errors";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
beforeEach(() => { h.authFetch.mockReset(); h.uid = "u1"; });

describe("the stored text", () => {
  it("one read, no model call", async () => {
    h.authFetch.mockResolvedValueOnce(json({ cached: true, explanation: "Text.", lang: "de" }));
    expect(await readStoredText(42, "de")).toEqual({ text: "Text.", lang: "de" });
    expect(h.authFetch.mock.calls).toEqual([["/api/ai-chat?questionId=42"]]);
  });
  it("in the other app language it takes a stored translation, else the original with its own language", async () => {
    h.authFetch.mockResolvedValueOnce(json({ cached: true, explanation: "Text.", lang: "de" })).mockResolvedValueOnce(json({ translations: { en: "Words." } }));
    expect(await readStoredText(42, "en")).toEqual({ text: "Words.", lang: "en" });
    h.authFetch.mockResolvedValueOnce(json({ cached: true, explanation: "Text.", lang: "de" })).mockRejectedValueOnce(new TypeError("x"));
    expect(await readStoredText(42, "en")).toEqual({ text: "Text.", lang: "de" });
    expect(h.authFetch.mock.calls.every((c) => (c[1] as RequestInit | undefined)?.method === undefined)).toBe(true);
  });
  it("T1-08: German is no target of the translate route, so an English text is shown as it is, without asking", async () => {
    h.authFetch.mockResolvedValueOnce(json({ cached: true, explanation: "Because.", lang: "en" }));
    expect(await readStoredText(42, "de")).toEqual({ text: "Because.", lang: "en" });
    expect(h.authFetch).toHaveBeenCalledTimes(1);
  });
  it("none is null; a failed read throws, so the panel offers a retry instead of saying there is none", async () => {
    h.authFetch.mockResolvedValueOnce(json({ cached: false }));
    expect(await readStoredText(42, "de")).toBeNull();
    h.authFetch.mockResolvedValueOnce(json({}, 503));
    await expect(readStoredText(42, "de")).rejects.toThrow();
  });
});

describe("the personal answer", () => {
  it("goes to the route of before with the long timeout and hands the limits on", async () => {
    h.authFetch.mockResolvedValueOnce(json({ error: "daily_limit" }, 429, { "Retry-After": "60" }));
    const body = { messages: [{ role: "user" as const, content: "x" }], questionId: 42, lang: "de" as const, help: { kind: "why" as const, selected: ["A"], lang: "de" as const } };
    expect(await postHelp(body)).toEqual({ status: 429, body: { error: "daily_limit" }, retryAfter: "60" });
    expect(h.authFetch.mock.calls[0][0]).toBe("/api/ai-chat");
    expect(h.authFetch.mock.calls[0][1]).toMatchObject({ method: "POST", timeoutMs: AI_CLIENT_TIMEOUT_MS, body: JSON.stringify(body) });
  });
  it("language sources start with the translator", () => {
    expect(languageSources()[0]).toBe("ru");
  });
});

describe("refreshAiHelp", () => {
  it("asks the switches once more, and nothing for a visitor", async () => {
    h.authFetch.mockResolvedValue(json({ card: true, start: false, way: "none" }));
    await refreshAiHelp();
    expect(h.authFetch).toHaveBeenCalledTimes(1);
    expect(h.authFetch.mock.calls[0][0]).toBe("/api/ai-help/switches");
    h.uid = null;
    await refreshAiHelp();
    expect(h.authFetch).toHaveBeenCalledTimes(1);
  });
});

describe("review 1, finding 3: one conversation per learner, question and choice", () => {
  const card = { questionId: 42, topic: "Innere Medizin", uiLang: "de" as const, selected: ["A"] };
  it("coming back to the card (exam review, next and previous) finds it again", () => {
    expect(cardThread(card)).toBe(cardThread({ ...card, selected: ["A"] }));
  });
  it("another choice, question, language or learner has its own", () => {
    const first = cardThread(card);
    for (const other of [{ ...card, selected: ["B"] }, { ...card, questionId: 43 }, { ...card, uiLang: "en" as const }]) expect(cardThread(other)).not.toBe(first);
    h.uid = "u2";
    expect(cardThread(card)).not.toBe(first);
  });
  it("keeps the last forty only", () => {
    const first = cardThread(card);
    for (let i = 100; i < 140; i++) cardThread({ ...card, questionId: i });
    expect(cardThread(card)).not.toBe(first);
  });
});

describe("a failed refresh", () => {
  it("keeps the last known way as the first value of the next card and asks again there", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
    try {
      h.authFetch.mockResolvedValueOnce(json({ card: true, start: false, way: "credits" }));
      await refreshAiHelp();
      h.authFetch.mockResolvedValueOnce(json({ card: false, start: false, way: "none" }, 503));
      await refreshAiHelp();
      expect(JSON.parse(store.get(aiHelpCacheKey("u1"))!)).toEqual({ card: true, start: false, way: "credits", at: 0 });
    } finally { vi.unstubAllGlobals(); }
  });
});
