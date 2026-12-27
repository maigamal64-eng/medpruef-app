/**
 * assistant-1225 on the 28 December release: a person who writes on the answered card that they do not want to live
 * gets the same fixed text as without the switch, before any switch is read, any model call and any charge, and the
 * help panel shows it as the card chat does: call links, from its first line, nothing to vote or ask about it. Made up messages.
 */
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CRISIS_REPLY } from "@/lib/mentor/crisis-reply";

const h = vi.hoisted(() => ({ flag: vi.fn(), service: vi.fn(), claude: vi.fn(), limit: vi.fn() }));
vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: "11111111-1111-4111-8111-111111111111", tier: "pro", role: "user" }), isFreeAccess: () => false, isPaidAccess: () => true }));
vi.mock("@/lib/admin/flags", () => ({ flag: h.flag }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: h.service }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: h.limit, rateKey: () => "k", rateLimitHeaders: () => ({}) }));
vi.mock("@/lib/ai/anthropic", async (orig) => ({ ...(await orig<typeof import("@/lib/ai/anthropic")>()), callClaude: h.claude }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/quiz", useSearchParams: () => new URLSearchParams() }));

import { POST } from "@/app/api/ai-chat/route";
import { AiHelpPanel } from "@/components/ai-help/AiHelpPanel";
import { createHelpThread, type HelpPostBody, type HelpState } from "@/components/ai-help/help-thread";
import { ToastProvider } from "@/components/ui";

const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const post = async (body: HelpPostBody) => {
  const res = await POST(new NextRequest("http://localhost/api/ai-chat", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json(), retryAfter: null };
};
beforeEach(() => {
  vi.clearAllMocks();
  h.flag.mockImplementation(() => new Promise<boolean>(() => undefined)); // a switch that never answers
  h.service.mockImplementation(() => { throw new Error("no database in a crisis"); });
});

describe("the crisis text on the answered card with the help switched on", () => {
  it.each([["de", "Ich will nicht mehr leben."], ["en", "I want to kill myself"], ["ar", "مش عايز أعيش"]] as const)("%s: no switch, limit, model or database stands before it", async (lang, message) => {
    const res = await post({ messages: [{ role: "assistant", content: "Weil." }, { role: "user", content: message }], questionId: 42, lang: "de", help: { kind: "own", selected: ["Aspirin"], lang: "de" } });
    expect(res).toMatchObject({ status: 200, body: { reply: CRISIS_REPLY[lang], crisis: true } });
    for (const spy of [h.flag, h.service, h.claude, h.limit]) expect(spy).not.toHaveBeenCalled();
  }, 4_000);

  const talk = async (track = vi.fn()) => {
    const answers = vi.fn(async (body: HelpPostBody) => (body.help.kind === "why" ? { status: 200, body: { reply: "**Weil.** Kurz." }, retryAfter: null } : post(body)));
    const thread = createHelpThread({ questionId: 42, topic: "x", uiLang: "de", selected: ["Aspirin"], firstPrompt: "Erkläre.", post: answers, readStored: async () => null, offline: () => false, now: () => 0, track });
    thread.open(); thread.start("chat"); await flush();
    thread.ask({ kind: "own", text: "Ich will nicht mehr leben." });
    await vi.waitFor(() => expect(thread.get().pending).toBeNull());
    return { thread, track };
  };
  it("the thread knows it is no AI answer and does not count it as one", async () => {
    const { thread, track } = await talk();
    expect(thread.get().turns.at(-1)).toMatchObject({ text: CRISIS_REPLY.de, crisis: true, stored: false });
    expect(thread.get().turns[0]).not.toHaveProperty("crisis");
    expect(track.mock.calls.filter(([name]) => name === "ai_help_answer")).toHaveLength(1); // the explanation before
  });
  const panel = (thread: Awaited<ReturnType<typeof talk>>["thread"], state: Partial<HelpState> = {}, way: "chat" | "credits" | "confirm" | "none" = "chat") => {
    const fixed = { ...thread.get(), ...state };
    return renderToStaticMarkup(createElement(ToastProvider, null, createElement(AiHelpPanel, { active: true, lang: "de", questionId: 42, topic: "x", options: [{ text: "Lithium", correct: true }, { text: "Aspirin", correct: false }], selected: [1], way, focusKey: 0, onReport: () => {}, thread: { ...thread, get: () => fixed } })));
  };
  it("the panel shows every number as a call link, and nothing that belongs to an AI answer", async () => {
    const { thread } = await talk();
    const out = panel(thread);
    const reply = out.slice(out.indexOf("data-crisis-reply"));
    for (const n of ["142", "116123", "08001110111", "144", "112"]) expect(reply).toContain(`href="tel:${n}"`);
    expect(reply).not.toMatch(/data-ai-trust|data-ai-help-vote|data-ai-help-chip|Lernnotiz/);
    expect(reply).toContain("<input"); // the person can write on
    expect(reply).not.toMatch(/autofocus/i);
  });
  it("the explanation before it keeps its own trust line", async () => {
    const { thread } = await talk();
    const out = panel(thread);
    expect(out.slice(0, out.indexOf("data-crisis-reply"))).toContain("data-ai-trust");
  });
  it.each(["daily_limit", "monthly_limit", "server"] as const)("%s with a stored text: no field, so the crisis line stands there", async (kind) => {
    const { thread } = await talk();
    const stored = { id: 1, kind: "why" as const, ask: null, text: "Gespeichert.", lang: "de" as const, stored: true, vote: null };
    const out = panel(thread, { turns: [stored], failure: { kind, retryable: kind === "server" } as never });
    expect(out).not.toContain("<input");
    for (const n of ["142", "116123"]) expect(out).toContain(`href="tel:${n}"`);
    expect(panel(thread, { turns: [{ ...stored, stored: false }] })).not.toContain("data-crisis-line");
  });
  it.each(["none", "confirm"] as const)("%s: no field and no way to the mentor, so the crisis line stands there, once, with and without a stored text", async (way) => {
    const { thread } = await talk();
    const stored = { id: 1, kind: "why" as const, ask: null, text: "Gespeichert.", lang: "de" as const, stored: true, vote: null };
    for (const state of [{ turns: [stored], noStored: false }, { turns: [], noStored: true }]) {
      const out = panel(thread, state, way);
      expect(out).not.toContain("<input");
      expect(out.match(/data-crisis-line/g)).toHaveLength(1);
      for (const n of ["142", "116123"]) expect(out).toContain(`href="tel:${n}"`);
    }
    // With credits the door leads to the mentor sheet, which has its field.
    expect(panel(thread, { turns: [stored] }, "credits")).not.toContain("data-crisis-line");
  });
  it("a screen reader is not told that an explanation is there", async () => {
    const { thread } = await talk();
    expect(panel(thread)).toMatch(/<p role="status" class="sr-only"><\/p>/);
  });
});
