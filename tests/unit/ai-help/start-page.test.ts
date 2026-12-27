/** assistant-1225, SPEC section 5: the mentor's own page with `mentor_start_v3` on, as markup and as the request a tap sends. */
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MentorChatRequest, MentorUsageResponse } from "@/lib/mentor/contract";
import type { AiHelpStart } from "@/lib/ai-help/contract";

const h = vi.hoisted(() => ({
  lang: "de", usage: { status: "loading" } as unknown, offers: [] as unknown[], help: { card: false, start: true, way: "chat" as string },
  confirm: null as { credits: number; questions: number } | null, sent: [] as unknown[], tracked: [] as Array<[string, unknown]>, pick: null as null | ((s: unknown) => void), composer: {} as Record<string, unknown>,
}));
vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });
vi.mock("react", async (orig) => {
  const real = await orig<typeof import("react")>();
  const isUsage = (v: unknown) => typeof v === "object" && v !== null && Object.keys(v).length === 1 && (v as { status?: unknown }).status === "loading";
  return { ...real, useState: (init: unknown) => real.useState(isUsage(init) ? h.usage : Array.isArray(init) && init.length === 0 ? h.offers : init) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/mentor", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/mentor/MentorFrame", () => ({ useMentorSession: () => ({ uiLang: h.lang, navLang: "de", userId: "u1", userName: "", totalXp: 0, resolved: true }), default: (p: { children: unknown }) => p.children }));
vi.mock("@/lib/ai-help/useAiHelp", async (orig) => ({ ...(await orig<typeof import("@/lib/ai-help/useAiHelp")>()), useAiHelp: () => h.help }));
vi.mock("@/lib/hooks/useUserTier", () => ({ useUserTier: () => ({ referralSurface: false, firstRunConfirm: h.confirm }) }));
vi.mock("@/components/email-confirm/EmailConfirmLine", () => ({ default: (p: { lineText?: string }) => React.createElement("i", { "data-confirm": "" }, p.lineText) }));
vi.mock("@/components/mentor/TodayCard", () => ({ default: (p: { onPlan?: unknown }) => React.createElement("i", { "data-today": p.onPlan ? "plan" : "practice" }) }));
vi.mock("@/lib/tracker", () => ({ trackEvent: (name: string, data: unknown) => { h.tracked.push([name, data]); } }));
vi.mock("@/components/mentor/client", () => ({ loadMentorApi: async () => ({ chat: async (req: unknown) => { h.sent.push(req); return { ok: true, sawFinal: true, sawError: false }; } }) }));
// The real page part, with its props kept so that a tap can be made without a browser.
vi.mock("@/components/mentor/MentorStart", async (orig) => {
  const real = await orig<typeof import("@/components/mentor/MentorStart")>();
  return { ...real, default: (p: Parameters<typeof real.default>[0]) => { h.pick = p.onPick as never; return createElement(real.default, p); } };
});
vi.mock("@/components/mentor/Composer", async (orig) => {
  const real = await orig<typeof import("@/components/mentor/Composer")>();
  return { ...real, default: (p: Parameters<typeof real.default>[0]) => { h.composer = p as never; return createElement(real.default, p); } };
});

import MentorChatScreen from "@/components/mentor/MentorChatScreen";
import MentorStart from "@/components/mentor/MentorStart";
import { startersFor } from "@/components/mentor/mentor-start";

const page = () => renderToStaticMarkup(createElement(MentorChatScreen));
const base = { state: "ok", credits_left: 25, messages_left_estimate: 20, next_expiry: null, sources: ["gift"], subscriptions: [], can_buy: true, v2: true } as unknown as MentorUsageResponse;
const usageOf = (over: Record<string, unknown> = {}) => ({ ...base, ...over }) as MentorUsageResponse;
const ready = (over: Record<string, unknown> = {}) => ({ status: "ready", usage: usageOf(over) });
const NONE = { state: "none", credits_left: 0, sources: ["none"], referral_credits: 100 };
const OFFERS = [{ package_id: "mentor_basis", kind: "subscription", period_days: 30, price_eur_cents: 490, credits: 150 }];
const START: AiHelpStart = { lastWrong: { questionId: 63875, stem: "Welche Befunde erwarten Sie bei einer Läsion…", selected: "Muskelatrophie" }, exam: "kenntnispruefung" };
const start = (over: Partial<Parameters<typeof MentorStart>[0]> = {}) => renderToStaticMarkup(createElement(MentorStart, {
  lang: "de", phase: "write", usage: usageOf(), offers: [], way: "chat", learnerId: "u1", exhausted: null, canSend: true, onPick: () => {}, onPlan: () => {}, given: START, ...over,
}));
const flush = () => new Promise((r) => setImmediate(r));

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-25T10:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => { h.lang = "de"; h.usage = ready(); h.offers = []; h.help = { card: false, start: true, way: "chat" }; h.confirm = null; h.sent = []; h.tracked = []; });

describe("where it stands", () => {
  it("on the page instead of the empty state", () => {
    const out = page();
    expect(out).toContain("data-mentor-start");
    expect(out).toContain("Was möchten Sie verstehen?");
    expect(out).not.toContain("Öffnen Sie eine Übungsfrage");
    expect(out).not.toContain("Zum Ausprobieren");
  });
  it("never in the sheet (nor with a question attached: mentor-screen.test.ts)", () => {
    const sheet = { entry: { mode: "explain", entry: "question", questionId: 7, answered: true, draft: "" }, moment: "after_answer", onClose: () => {} };
    expect(renderToStaticMarkup(createElement(MentorChatScreen, { sheet } as never))).not.toContain("data-mentor-start");
  });
  it("the free taste pays for deadlines only and keeps its page", () => {
    h.usage = ready({ sources: ["none"], trial: { credits: 5, credits_left: 5, expires_at: "2027-01-10T00:00:00Z", expired: false, free_taste: true } });
    expect(page()).not.toContain("data-mentor-start");
  });
});

describe("the field", () => {
  it("names what can be typed; the mode row is gone and the language stays", () => {
    const out = page();
    expect(out).toContain('placeholder="Thema, Frage oder Frist eingeben"');
    expect(out).not.toContain("Worum geht es?");
    expect(out).not.toContain("data-mentor-scope");
    expect(out).toContain("Antwortsprache");
    h.lang = "en";
    expect(page()).toContain('placeholder="Type a topic, question or deadline"');
  });
  it("a typed message still goes out as deadlines and rules, the mode in which the bank is searched too", () => {
    page();
    expect(h.composer.mode).toBe("facts");
  });
});

describe("with credits", () => {
  it("the own mistake leads with its first words and the chosen answer, the others follow as buttons", () => {
    const out = start();
    const at = (s: string) => { const i = out.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
    const order = ["Was möchten Sie verstehen?", "MedPrüf-Fragenbank", "Ihre letzte falsche Antwort", "Welche Befunde erwarten Sie", "Muskelatrophie", "Warum ist meine Antwort falsch?", "kritische Ischämie?", "SIP4a-Termin", "Womit soll ich heute anfangen?", "data-today"].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect((out.match(/data-mentor-starter="/g) ?? []).length).toBe(4);
    expect((out.match(/data-mentor-starter-lead/g) ?? []).length).toBe(1);
    expect(out).toMatch(/<button[^>]*data-mentor-starter="own_mistake"[^>]*data-mentor-starter-lead/);
    for (const b of out.match(/<button[^>]*data-mentor-starter[^>]*>/g) ?? []) { expect(b).toContain('type="button"'); expect(b).toMatch(/min-h-(11|12)/); }
    expect(out).not.toMatch(/Pakete|€|disabled=""/);
  });
  it("without an own mistake the topic leads", () => {
    const out = start({ given: { lastWrong: null, exam: "pharma" } });
    expect(out).toMatch(/<button[^>]*data-mentor-starter="topic"[^>]*data-mentor-starter-lead/);
    expect(out).toContain("Wie wirkt Rivaroxaban?");
    expect(out).not.toContain("Ihre letzte falsche Antwort");
  });
  it("the German question keeps its language in the English page", () => {
    const out = start({ lang: "en" });
    expect(out).toMatch(/lang="de"[^>]*>Welche Befunde erwarten Sie/);
    expect(out).toContain("Your last wrong answer");
    expect(out).toContain("What should I start with today?");
  });
  it("while the balance or the own mistake is on its way: a quiet place, no starter that does nothing", () => {
    for (const out of [start({ phase: "loading" }), start({ given: undefined })]) {
      expect(out).toContain('aria-busy="true"');
      expect(out).not.toContain("data-mentor-starter=");
      expect(out).toContain("Was möchten Sie verstehen?");
    }
  });
  it("the balance could not be loaded: the starters wait, as Send does", () => {
    const out = start({ canSend: false });
    expect((out.match(/<button[^>]*disabled=""[^>]*data-mentor-starter|<button[^>]*data-mentor-starter[^>]*disabled=""/g) ?? []).length).toBe(4);
  });
});

describe("a tap", () => {
  const starters = startersFor({ lastWrong: START.lastWrong, exam: "kenntnispruefung", v2: true, lang: "de" });
  const tap = async (i: number) => { page(); h.pick!(starters[i]); await flush(); await flush(); return h.sent[0] as MentorChatRequest; };
  it("own mistake: the card's request, at once", async () => {
    const { client_request_id, ...req } = await tap(0);
    expect(client_request_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(req).toEqual({ message: "Warum ist meine Antwort falsch?", lang: "de", mode: "explain", entry: "question", question_id: 63875, selected_option_text: "Muskelatrophie", answered: true });
  });
  it("topic, dates and today: the fields of a typed message, each in its mode", async () => {
    for (const [i, mode] of [[1, "facts"], [2, "facts"], [3, "study"]] as const) {
      h.sent = [];
      const req = await tap(i);
      expect(req).toEqual({ message: starters[i].text, lang: "de", mode, entry: "nav", client_request_id: req.client_request_id });
    }
  });
  it("is counted with its fixed word", async () => {
    await tap(0);
    expect(h.tracked.filter(([n]) => n === "mentor_start_tap")).toEqual([["mentor_start_tap", { entry: "mentor", lang: "de", mode: "explain", starter: "own_mistake" }]]);
  });
  it("nothing goes out while the balance is not confirmed or does not allow it", async () => {
    for (const usage of [{ status: "loading" }, { status: "error" }, ready({ state: "exhausted", credits_left: 0 })]) {
      h.usage = usage;
      expect(await tap(0)).toBeUndefined();
      expect(h.tracked).toEqual([]);
    }
  });
});

describe("without credits", () => {
  it("newcomer: what it does, the way to the credits, a sample, inviting, and the price last", () => {
    h.usage = ready(NONE); h.offers = OFFERS; h.help = { card: false, start: true, way: "confirm" }; h.confirm = { credits: 25, questions: 10 };
    const out = page();
    const at = (s: string) => { const i = out.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
    const order = ["Was möchten Sie verstehen?", "von offiziellen Seiten.", "um 25 Gratis-Credits zu erhalten", "Kann ich mich für die SIP4a", 'data-today="practice"', "Oder laden Sie", "Der Mentor läuft mit Credits.", "Pakete ansehen"].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // One way to the packages, at the end; the field carries no second one.
    expect((out.match(/Pakete ansehen/g) ?? []).length).toBe(1);
    expect(out).toContain('href="/mentor/packages?from=first_run"');
    expect(out).not.toContain("data-mentor-starter=");
    expect(h.composer.blockedActionHref).toBeNull();
  });
  it("the way to the credits only when it is open", () => {
    h.usage = ready(NONE); h.offers = OFFERS; h.help = { card: false, start: true, way: "none" }; h.confirm = { credits: 25, questions: 10 };
    expect(page()).not.toContain("data-confirm");
  });
  it("used up: never empty, the sample one tap away, what comes next last", () => {
    h.usage = ready({ state: "exhausted", credits_left: 0, sources: ["none"], referral_credits: 100 }); h.offers = OFFERS;
    const out = page();
    expect(out).toContain("Beispielantwort ansehen");
    expect(out).not.toContain("Kann ich mich für die SIP4a");
    expect(out).toContain('data-today="practice"');
    expect(out).toContain("Credits aufgebraucht.");
    expect(out).toContain('href="/mentor/packages?from=exhausted&amp;select=mentor_basis#topup"');
    expect(out.indexOf("Oder laden Sie")).toBeLessThan(out.indexOf("Credits aufgebraucht."));
  });
  it("no price line before the prices are read, and no packages link where nothing is sold", () => {
    h.usage = ready(NONE);
    expect(page()).not.toContain("Pakete starten bald");
    h.usage = ready({ ...NONE, can_buy: false });
    expect(page()).toContain("Pakete starten bald");
    h.usage = ready({ state: "exhausted", credits_left: 0, sources: ["none"], can_buy: false });
    expect(page()).not.toContain("/mentor/packages");
  });
  it("a paused mentor: no starter, no price, still something to read", () => {
    h.usage = ready({ state: "resting" });
    const out = page();
    expect(out).toContain("Beispielantwort ansehen");
    expect(out).toContain('data-today="practice"');
    expect(out).not.toMatch(/data-mentor-starter=|Pakete ansehen/);
  });
});
