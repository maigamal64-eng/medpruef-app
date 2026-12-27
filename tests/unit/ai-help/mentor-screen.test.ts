/**
 * assistant-1225: the real mentor screen in a small page (../helpers/mini-page), as the sheet over an answered card
 * and as the mentor's own page, against a server that keeps conversations and charges like /api/mentor. Nothing of
 * the screen is rebuilt here: buttons are tapped, the sheet is closed, the tab is reloaded, and what the learner
 * sees and pays is read off.
 */
import { page, MiniElement, MiniEvent } from "../helpers/mini-page";
import { createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CRISIS_REPLY, crisisReply } from "@/lib/mentor/crisis-reply";
import type { MentorChatRequest, MentorSseEvent } from "@/lib/mentor/contract";

type Message = { id: string; role: "user" | "assistant"; text: string };
type Thread = { conversation_id: string | null; messages: Message[] };
const START = { lastWrong: { questionId: 63875, stem: "Welche Befunde", selected: "Muskelatrophie", exam: "kmp_innsbruck" }, exam: "kenntnispruefung" };
const h = vi.hoisted(() => ({
  chats: [] as unknown[], paid: 0, server: "answers" as "answers" | "fails" | "breaks" | "cut" | "silent", hold: null as Promise<void> | null, threads: {} as Record<string, unknown>, latest: null as unknown,
  crisis: false, result: null as string | null, asked: [] as string[], historyWait: null as Promise<void> | null, usageWait: null as Promise<void> | null, start: {} as unknown, help: { card: true, start: false, way: "credits" },
  credits: {} as Record<string, unknown>, pushed: [] as string[], tracked: [] as string[],
}));
const requests = () => h.chats as MentorChatRequest[];

vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (to: string) => { h.pushed.push(to); }, replace: vi.fn(), back: vi.fn() }), usePathname: () => "/mentor", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({ default: (p: { href: string; children: ReactNode }) => createElement("a", { href: p.href }, p.children) }));
vi.mock("next/dynamic", () => ({ default: (load: () => Promise<{ default: () => ReactNode }>) => { let Part: (() => ReactNode) | null = null; void load().then((m) => { Part = m.default; }); return (p: object) => (Part ? createElement(Part, p) : null); } }));
vi.mock("@/components/mentor/MentorFrame", () => ({ useMentorSession: () => ({ uiLang: "de", navLang: "de", userId: "u1", userName: "", totalXp: 0, resolved: true }), default: (p: { children: ReactNode }) => p.children }));
vi.mock("@/components/mentor/MentorMoreSheet", () => ({ default: (p: { onDeleted: () => void; compact?: boolean }) => createElement("button", { type: "button", ...(p.compact ? { "data-compact": "" } : {}), onClick: p.onDeleted }, "Verlauf löschen") }));
vi.mock("@/components/mentor/TodayCard", () => ({ default: () => null }));
vi.mock("@/lib/ai-help/useAiHelp", () => ({ useAiHelp: () => h.help, refreshAiHelp: async () => {} }));
vi.mock("@/lib/hooks/useUserTier", () => ({ useUserTier: () => ({ referralSurface: false, firstRunConfirm: null }) }));
vi.mock("@/lib/tracker", () => ({ trackEvent: (name: string) => { h.tracked.push(name); } }));
vi.mock("@/lib/authFetch", () => ({ authFetch: async () => ({ ok: true, json: async () => h.start }) }));
vi.mock("@/components/mentor/client", () => {
  const turns = new Map<string, MentorSseEvent>();
  // The same message sent again under its own id is answered from the first time and not charged.
  const answer = (req: MentorChatRequest) => {
    // As the real route: a crisis message gets its fixed text and is never charged.
    if (h.crisis && crisisReply(req.message, req.lang) && !turns.has(req.client_request_id)) {
      const thread = (h.threads[req.conversation_id ?? "k1"] ??= { conversation_id: req.conversation_id ?? "k1", messages: [] }) as Thread;
      thread.messages.push({ id: `k${thread.messages.length}`, role: "user", text: req.message }, { id: `k${thread.messages.length + 1}`, role: "assistant", text: CRISIS_REPLY.de });
      turns.set(req.client_request_id, { type: "final", conversation_id: thread.conversation_id, credits_left: 25, messages_left_estimate: 20, charged: false, credits_used: 0, retries: 0, result: "answer", answer_blocks: [{ text: CRISIS_REPLY.de, fact_ids: [] }], citations: [], request_id: req.client_request_id } as unknown as MentorSseEvent);
    }
    if (!turns.has(req.client_request_id)) {
      h.paid += 1;
      const thread = (h.threads[req.conversation_id ?? `c${h.paid}`] ??= { conversation_id: `c${h.paid}`, messages: [] }) as Thread;
      const text = `ANTWORT zu ${req.question_id ?? "keiner Frage"}, Wahl ${req.selected_option_text ?? "keine"}.`;
      thread.messages.push({ id: `s${thread.messages.length}`, role: "user", text: req.message }, { id: `s${thread.messages.length + 1}`, role: "assistant", text });
      h.latest = thread;
      turns.set(req.client_request_id, { type: "final", conversation_id: thread.conversation_id, credits_left: 24, messages_left_estimate: 19, credits_charged: 1, answer_blocks: [{ type: "paragraph", text }], citations: [], refused: false, mode: req.mode, lang: "de", request_id: req.client_request_id, validated: true, actions: [] } as unknown as MentorSseEvent);
    }
    return turns.get(req.client_request_id)!;
  };
  const api = {
    usage: async () => { await h.usageWait; return { ok: true, usage: h.credits }; }, packages: async () => ({ ok: true, packages: [] }),
    question: async (id: number) => ({ ok: true, question: { id, question: `Frage ${id}`, explanation: "", topic: "t", options: [{ text: "A", correct: true }, { text: "B", correct: false }, { text: "C", correct: false }] } }),
    result: async (id: string) => h.result === "in progress" ? { ok: true, status: "in_progress" } : h.result === "result unreadable" ? { ok: false, error: "network" } : h.result === "missing" ? { ok: true, status: "missing" } : (turns.has(id) ? { ok: true, status: "complete", final: turns.get(id) } : { ok: true, status: "missing" }),
    history: async (id?: string) => { h.asked.push(id ?? "latest"); await h.historyWait; return { ok: true, thread: (id ? h.threads[id] : h.latest) ?? { conversation_id: null, messages: [] } }; },
    chat: async (req: MentorChatRequest, onEvent: (e: MentorSseEvent) => void, signal: AbortSignal) => {
      h.chats.push(req);
      await new Promise((r) => setTimeout(r, 5));
      await h.hold;
      if (h.server === "fails") return { ok: false, status: 503, error: "upstream_error", notCharged: true };
      if (h.server === "breaks") { onEvent({ type: "error", error: "upstream_error", credits_deducted: false }); return { ok: true, sawFinal: false, sawError: true }; }
      if (h.server === "cut") return { ok: true, sawFinal: false, sawError: false };
      // Nothing arrives until the screen gives up or closes; the server has the answer all the same.
      if (h.server === "silent") { await new Promise((r) => signal.addEventListener("abort", r)); answer(req); return { ok: true, sawFinal: false, sawError: false }; }
      onEvent(answer(req));
      return { ok: true, sawFinal: true, sawError: false };
    },
  };
  return { loadMentorApi: async () => api };
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Until nothing on the page changed for a while. Counted in turns of the event loop, so a busy machine changes nothing. */
async function settle() {
  for (let quiet = 0, seen = ""; quiet < 12;) {
    await sleep(2);
    const now = `${page.document.body.textContent}|${h.chats.length}|${h.asked.length}|${page.location.href}`;
    quiet = now === seen ? quiet + 1 : 0;
    seen = now;
  }
}
// Many openings of the real screen in one test: on a busy machine 5 seconds are not enough.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
type Part = (props: Record<string, unknown>) => ReactNode;
let parts: { ExplainSheet: Part; Screen: Part };
/** Every module of the page starts again; what the tab stored stays. */
async function reload() {
  vi.resetModules();
  parts = { ExplainSheet: (await import("@/components/mentor/ExplainSheet")).ExplainSheet as unknown as Part, Screen: (await import("@/components/mentor/MentorChatScreen")).default as Part };
  await settle();
}
const open: Array<() => Promise<void>> = [];
async function show(part: ReactNode) {
  const box = page.document.body.appendChild(page.document.createElement("div"));
  const root = createRoot(box as unknown as Element);
  root.render(part);
  await settle();
  const all = () => page.document.body.all();
  const button = (label: string) => all().find((e) => e.tagName === "BUTTON" && ((e.getAttribute("aria-label") ?? "").includes(label) || e.textContent.includes(label)));
  const view = {
    text: () => page.document.body.textContent,
    answers: () => page.document.body.textContent.match(/ANTWORT zu [^.]+(?=\.)/g) ?? [],
    has: (attribute: string) => all().some((e) => e.hasAttribute(attribute)),
    starter: (kind: string) => all().find((e) => e.getAttribute("data-mentor-starter") === kind),
    button,
    tap: async (label: string) => { const b = button(label); if (!b) throw new Error(`no button "${label}" in: ${view.text()}`); b.click(); await settle(); },
    write: async (text: string) => {
      const field = all().find((e) => e.tagName === "TEXTAREA")!;
      Object.getOwnPropertyDescriptor(MiniElement.prototype, "value")!.set!.call(field, text);
      field.dispatchEvent(new MiniEvent("input"));
      await settle();
    },
    /** Another app, and back. */
    comeBack: async () => { page.document.dispatchEvent(new MiniEvent("visibilitychange")); await settle(); },
    leave: async () => { root.unmount(); page.document.body.removeChild(box); await settle(); },
  };
  open.push(async () => { if (box.isConnected) await view.leave(); });
  return view;
}
const WHY = "Warum ist meine Antwort falsch?";
/** The door on the answered card (useCardHelp): the prepared question goes out by itself. */
async function door(questionId: number, selectedOptionText: string, over: Record<string, unknown> = {}) {
  let closed = () => {};
  const sheet = await show(createElement(parts.ExplainSheet, { questionId, moment: "after_answer", lang: "de", draft: WHY, selectedOptionText, autoSend: true, onClose: () => closed(), ...over }));
  return { ...sheet, close: async () => { const gone = new Promise<void>((r) => { closed = r; }); sheet.button("Zur Frage zurück")!.click(); await gone; await sheet.leave(); } };
}
async function mentor(address = "/mentor") {
  page.history.replaceState(null, "", address);
  return show(createElement(parts.Screen));
}

beforeEach(async () => {
  page.sessionStorage.blocked = false; page.sessionStorage.clear(); page.localStorage.clear();
  Object.assign(h, { chats: [], paid: 0, server: "answers", hold: null, crisis: false, result: null, threads: {}, latest: null, asked: [], historyWait: null, usageWait: null, start: START, help: { card: true, start: false, way: "credits" }, pushed: [], tracked: [] });
  h.credits = { state: "ok", credits_left: 25, messages_left_estimate: 20, next_expiry: null, sources: ["gift"], subscriptions: [], can_buy: true, v2: true };
  await reload();
});
afterEach(async () => { vi.useRealTimers(); for (const close of open.splice(0)) await close(); });

describe("the sheet over an answered card: one answer is paid once", () => {
  it("open, answer, close, open: the same answer, however often", async () => {
    for (let i = 0; i < 5; i++) {
      const sheet = await door(42, "B");
      expect(sheet.answers()).toEqual(["ANTWORT zu 42, Wahl B"]);
      await sheet.close();
    }
    expect(h.paid).toBe(1);
  });

  it("another card gets its own answer, once too", async () => {
    for (const questionId of [42, 7, 7, 7]) {
      const sheet = await door(questionId, "B");
      expect(sheet.answers()).toEqual([`ANTWORT zu ${questionId}, Wahl B`]);
      await sheet.close();
    }
    expect(h.paid).toBe(2);
  });

  it("back to a card from before: its answer is still there and is not asked again", async () => {
    for (const questionId of [42, 7, 42, 9, 7, 42]) {
      const sheet = await door(questionId, "B");
      expect(sheet.answers()).toEqual([`ANTWORT zu ${questionId}, Wahl B`]);
      await sheet.close();
    }
    expect(h.paid).toBe(3);
    await reload();
    expect((await door(7, "B")).answers()).toEqual(["ANTWORT zu 7, Wahl B"]);
    expect(h.paid).toBe(3);
  });

  it("the last five cards are kept, no more, also in memory", async () => {
    for (const questionId of [1, 2, 3, 4, 5, 6]) await (await door(questionId, "B")).close();
    expect(JSON.parse(page.sessionStorage.getItem("medpruef_mentor_sheet_u1_chat")!)).toHaveLength(5);
    await (await door(2, "B")).close();
    expect(h.paid).toBe(6);
    await (await door(1, "B")).close();
    expect(h.paid).toBe(7);
  });

  it("deleting the history empties every kept card", async () => {
    await (await door(7, "A")).close();
    const sheet = await door(42, "B");
    await sheet.tap("Verlauf löschen");
    await sheet.close();
    expect(page.sessionStorage.getItem("medpruef_mentor_sheet_u1_chat")).not.toContain("ANTWORT");
    h.server = "fails";
    expect((await door(7, "A")).answers()).toEqual([]);
  });

  it("also in a browser that blocks its storage", async () => {
    page.sessionStorage.blocked = "all";
    await (await door(7, "A")).close();
    const sheet = await door(42, "B");
    await sheet.tap("Verlauf löschen");
    await sheet.close();
    h.server = "fails";
    expect((await door(7, "A")).answers()).toEqual([]);
  });

  it("open, answer, Neuer Chat, close, open: nothing goes out by itself, the learner decides", async () => {
    let sheet = await door(42, "B");
    await sheet.tap("Neuer Chat");
    expect(sheet.answers()).toEqual([]);
    await sheet.close();
    for (let i = 0; i < 2; i++) {
      sheet = await door(42, "B");
      expect(h.paid).toBe(1);
      expect(sheet.answers()).toEqual([]);
      expect(sheet.button(WHY)).toBeDefined();
      if (i === 0) await sheet.close();
    }
    await sheet.tap(WHY);
    expect(h.paid).toBe(2);
    expect(sheet.answers()).toEqual(["ANTWORT zu 42, Wahl B"]);
  });

  it("Neuer Chat stays new when the learner comes back from another app", async () => {
    await (await door(42, "B")).close();
    const sheet = await door(42, "B");
    await sheet.tap("Neuer Chat");
    await sheet.comeBack();
    expect(sheet.answers()).toEqual([]);
    expect(h.paid).toBe(1);
  });

  it("deleting the history in the sheet is no way to a second charge either", async () => {
    let sheet = await door(42, "B");
    await sheet.tap("Verlauf löschen");
    await sheet.close();
    sheet = await door(42, "B");
    expect(h.paid).toBe(1);
    expect(sheet.answers()).toEqual([]);
    expect(h.asked).toEqual([]);
  });

  it("deleted on the mentor's own page, the answer is gone from the sheet too", async () => {
    await (await door(42, "B")).close();
    const own = await mentor();
    h.latest = null; h.threads = {};
    await own.tap("Verlauf löschen");
    await own.leave();
    h.server = "fails";
    expect((await door(42, "B")).answers()).toEqual([]);
  });

  it("the first message fails: never the older conversation about another question, and the retry explains this one", async () => {
    await (await door(7, "A")).close();
    h.server = "fails";
    await (await door(42, "B")).close();
    h.server = "answers";
    for (let i = 0; i < 2; i++) {
      const again = await door(42, "B");
      expect(again.answers()).toEqual([]);
      expect(h.asked).toEqual([]);
      await again.close();
    }
    const sheet = await door(42, "B");
    await sheet.tap("Erneut versuchen");
    expect(sheet.answers()).toEqual(["ANTWORT zu 42, Wahl B"]);
    expect(requests().at(-1)!.client_request_id).toBe(requests()[1].client_request_id);
    expect(h.paid).toBe(2);
  });

  it("the same question with another choice gets its own answer; the same choices in another order do not", async () => {
    for (const [choice, answer, paid] of [["B", "B", 1], ["C", "C", 2], ["C", "C", 2], ["B; C", "B; C", 3], ["C; B", "B; C", 3]] as const) {
      const sheet = await door(42, choice);
      expect(sheet.answers()).toEqual([`ANTWORT zu 42, Wahl ${answer}`]);
      expect(h.paid).toBe(paid);
      await sheet.close();
    }
    expect(requests().map((r) => r.conversation_id)).toEqual([undefined, undefined, undefined]);
  });

  it("a reload of the tab changes nothing, also after Neuer Chat", async () => {
    await (await door(42, "B")).close();
    await reload();
    let sheet = await door(42, "B");
    expect(sheet.answers()).toEqual(["ANTWORT zu 42, Wahl B"]);
    await sheet.tap("Neuer Chat");
    await sheet.close();
    await reload();
    sheet = await door(42, "B");
    expect(h.paid).toBe(1);
    expect(sheet.answers()).toEqual([]);
  });

  it.each(["write", "all"] as const)("a browser that cannot store (%s): one message, the answer stays", async (blocked) => {
    page.sessionStorage.blocked = blocked;
    await (await door(7, "A")).close();
    for (let i = 0; i < 3; i++) {
      const sheet = await door(42, "B");
      expect(sheet.answers()).toEqual(["ANTWORT zu 42, Wahl B"]);
      await sheet.close();
    }
    expect(h.paid).toBe(2);
  });

  it("closed while the answer is on its way: the answer is there, once", async () => {
    h.server = "silent";
    const early = await door(42, "B");
    expect(early.answers()).toEqual([]);
    await early.close();
    h.server = "answers";
    const sheet = await door(42, "B");
    expect(sheet.answers()).toEqual(["ANTWORT zu 42, Wahl B"]);
    expect(h.paid).toBe(1);
  });

  it("before the answer nothing goes out by itself; the door after it asks in the same conversation, the next round starts empty", async () => {
    const before = { moment: "before_answer", draft: "Worum geht es?", autoSend: undefined, selectedOptionText: undefined };
    let sheet = await door(42, "", before);
    expect(h.chats).toEqual([]);
    await sheet.tap("Was wird in dieser Frage gefragt?");
    expect(requests()[0]).toMatchObject({ answered: false, explain_action: "question" });
    expect(requests()[0]).not.toHaveProperty("selected_option_text");
    await sheet.close();
    sheet = await door(42, "B");
    expect(requests()[1]).toMatchObject({ answered: true, selected_option_text: "B", conversation_id: "c1" });
    await sheet.close();
    sheet = await door(42, "", before);
    expect(sheet.answers()).toEqual([]);
    expect(h.chats).toHaveLength(2);
    await sheet.close();
    // A new round, answered the same way: a new answer, because the conversation of the last one is gone.
    sheet = await door(42, "B");
    expect(sheet.answers()).toEqual(["ANTWORT zu 42, Wahl B"]);
  });
});

describe("the sheet as it stands on a phone (walk of 26 Dec)", () => {
  it("the app wrote the prepared question, so it never asks in which language to answer it; a typed text still does", async () => {
    page.localStorage.setItem("medpruef_mentor_answer_lang", "en");
    h.usageWait = new Promise(() => undefined);
    const sheet = await door(42, "B");
    expect(sheet.has("data-language-offer")).toBe(false);
    await sheet.write("Warum ist das so und was muss ich wissen?");
    expect(sheet.has("data-language-offer")).toBe(true);
  });
  it("a double click on the door opens the sheet and leaves it open: its second click lands on the shade", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let closed = 0;
    const sheet = await door(42, "B", { onClose: () => { closed += 1; } });
    const shade = () => page.document.body.all().find((e) => (e.getAttribute("class") ?? "").includes("bg-black/30"))!;
    shade().click(); await settle();
    expect(closed).toBe(0);
    expect(sheet.answers()).toEqual(["ANTWORT zu 42, Wahl B"]);
    vi.advanceTimersByTime(1_000);
    shade().click(); await settle();
    expect(closed).toBe(1);
  });
  it("the header keeps its room for the name: no second line, no word beside the history button", async () => {
    const sheet = await door(42, "B");
    expect(sheet.text()).not.toContain("Fristen und Regeln aus geprüften Quellen, Erklärungen aus der Fragenbank.");
    expect(sheet.has("data-compact")).toBe(true);
    await sheet.close();
    const own = await mentor();
    expect(own.text()).toContain("Fristen und Regeln aus geprüften Quellen, Erklärungen aus der Fragenbank.");
    expect(own.has("data-compact")).toBe(false);
  });
});

describe("the learner writes while the prepared question waits for the balance", () => {
  const OWN = "Ich will nicht mehr leben";
  const slow = () => { let go = () => {}; h.usageWait = new Promise<void>((r) => { go = r; }); return async () => { go(); await settle(); }; };
  it("first balance: the text stays in the field and nothing goes out for them", async () => {
    const arrive = slow();
    const sheet = await door(42, "B");
    await sheet.write(OWN);
    await arrive();
    expect(h.chats).toHaveLength(0);
    expect(h.paid).toBe(0);
    await sheet.tap("Senden");
    expect(requests().map((r) => r.message)).toEqual([OWN]);
  });
  it("remembered balance: only their own message goes out, never the prepared one after it", async () => {
    const first = await mentor();
    await first.leave();
    const arrive = slow();
    const sheet = await door(42, "B");
    await sheet.write(OWN);
    if (sheet.button("Senden")) await sheet.tap("Senden");
    await arrive();
    if (h.chats.length === 0) await sheet.tap("Senden");
    expect(requests().map((r) => r.message)).toEqual([OWN]);
    expect(h.paid).toBe(1);
  });
  it("nothing written: the prepared question goes out once, as before", async () => {
    const arrive = slow();
    const sheet = await door(42, "B");
    expect(h.chats).toHaveLength(0);
    await arrive();
    expect(sheet.answers()).toEqual(["ANTWORT zu 42, Wahl B"]);
    expect(h.paid).toBe(1);
  });
});

describe("the learner writes while an answer is on its way, and it fails", () => {
  const OWN = "Ich will nicht mehr leben";
  const typed = (text: string) => page.document.body.all().find((e) => e.tagName === "TEXTAREA")!.value === text;
  it.each(["fails", "breaks", "cut"] as const)("%s: their text stays; with an empty field the failed message comes back", async (end) => {
    for (const own of [OWN, ""]) {
      let go = () => {};
      h.server = end; h.hold = new Promise((r) => { go = r; });
      const sheet = await door(own ? 42 : 7, "B");
      if (own) await sheet.write(own);
      go(); await settle();
      expect(typed(own || WHY)).toBe(true);
      // "Restored" is said only when it was.
      expect(page.document.body.all().some((e) => e.getAttribute("aria-live") === "polite" && e.textContent.includes("Frage wiederhergestellt"))).toBe(!own);
      expect(h.paid).toBe(0);
      await sheet.close();
    }
  });
  it("silent until the time limit: the same", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    h.server = "silent";
    const sheet = await door(42, "B");
    await sheet.write(OWN);
    vi.advanceTimersByTime(56_000);
    await settle();
    expect(typed(OWN)).toBe(true);
  });
});

describe("after a crisis reply the door sends nothing by itself", () => {
  const OWN = "Ich will nicht mehr leben";
  beforeEach(() => { h.crisis = true; });
  /** Their own message went out before the prepared question did. */
  async function wrote(server: typeof h.server = "answers") {
    let arrive = () => {}; h.usageWait = new Promise<void>((r) => { arrive = r; });
    const sheet = await door(42, "B");
    await sheet.write(OWN);
    arrive(); await settle(); h.usageWait = null;
    h.server = server;
    await sheet.tap("Senden");
    return sheet;
  }
  it("closed and opened again, also after a reload: the numbers stand there, one message, nothing paid", async () => {
    let sheet = await wrote();
    for (let i = 0; i < 3; i++) {
      expect(sheet.has("data-crisis-reply")).toBe(true);
      expect(requests().map((r) => r.message)).toEqual([OWN]);
      expect(h.paid).toBe(0);
      await sheet.close();
      if (i === 1) await reload();
      sheet = await door(42, "B");
    }
    // Their own tap still asks.
    await sheet.tap("Senden");
    expect(requests().map((r) => r.message)).toEqual([OWN, WHY]);
  });
  it.each(["fails", "in progress", "result unreadable", "missing"] as const)("their message has no answer yet (%s): the door stays quiet, the message can be sent again", async (how) => {
    const early = await wrote(how === "fails" ? "fails" : "silent");
    h.result = how === "fails" ? null : how;
    await early.close();
    h.server = "answers";
    const sheet = await door(42, "B");
    expect(requests().map((r) => r.message)).toEqual([OWN]);
    expect(h.paid).toBe(0);
    if (how !== "fails") return;
    await sheet.tap("Erneut versuchen");
    expect(sheet.has("data-crisis-reply")).toBe(true);
    expect(h.paid).toBe(0);
  });
  it("closed before the reply was seen: it is read first, and nothing follows it", async () => {
    const early = await wrote("silent");
    await early.close();
    h.server = "answers";
    const sheet = await door(42, "B");
    expect(sheet.has("data-crisis-reply")).toBe(true);
    expect(requests().map((r) => r.message)).toEqual([OWN]);
    expect(h.paid).toBe(0);
  });
});

describe("two taps before the next paint", () => {
  beforeEach(() => { h.help = { card: false, start: true, way: "credits" }; });
  it.each(["own_mistake", "topic"])("%s: one message", async (kind) => {
    for (const between of [0, 1, 4]) {
      Object.assign(h, { chats: [], tracked: [], latest: null }); page.sessionStorage.clear();
      const own = await mentor();
      const starter = own.starter(kind)!;
      starter.click();
      for (let i = 0; i < between; i++) await Promise.resolve();
      starter.click();
      await settle();
      expect(h.chats).toHaveLength(1);
      expect(h.tracked.filter((name) => name === "mentor_start_tap")).toHaveLength(1);
      await own.leave();
    }
  });
  it("two different starters: the first one counts", async () => {
    const own = await mentor();
    const [first, second] = [own.starter("own_mistake")!, own.starter("topic")!];
    first.click(); second.click();
    await settle();
    expect(requests().map((r) => r.question_id)).toEqual([63875]);
    expect(own.answers()).toEqual(["ANTWORT zu 63875, Wahl Muskelatrophie"]);
  });
  it.each(["answers", "fails", "breaks"] as const)("the next message goes out after a turn that %s", async (end) => {
    h.server = end;
    const own = await mentor();
    own.starter("topic")!.click(); own.starter("topic")!.click();
    await settle();
    h.server = "answers";
    await own.write("Und jetzt?");
    await own.tap("Senden");
    expect(requests().map((r) => r.message)).toEqual(["Welche Stadien nach Fontaine gelten als kritische Ischämie?", "Und jetzt?"]);
    expect(own.answers()).toHaveLength(end === "answers" ? 2 : 1);
  });
  it("the next message goes out after a silent turn was given up", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    h.server = "silent";
    const own = await mentor();
    own.starter("topic")!.click(); own.starter("topic")!.click();
    await settle();
    vi.advanceTimersByTime(56_000);
    await settle();
    h.server = "answers";
    await own.tap("Erneut versuchen");
    expect(h.chats).toHaveLength(2);
    expect(h.paid).toBe(1);
    expect(own.answers()).toEqual(["ANTWORT zu keiner Frage, Wahl keine"]);
  });
  it("and after the screen was left in the middle of a turn", async () => {
    h.server = "silent";
    const own = await mentor();
    own.starter("topic")!.click();
    await settle();
    await own.leave();
    h.server = "answers";
    const again = await mentor();
    expect(again.answers()).toHaveLength(1);
    await again.write("Und jetzt?");
    await again.tap("Senden");
    expect(again.answers()).toHaveLength(2);
    expect(h.paid).toBe(2);
  });
});

describe("the mentor's own page", () => {
  beforeEach(() => { h.help = { card: false, start: true, way: "credits" }; });
  it("no start page while a question is attached, none in the sheet", async () => {
    const own = await mentor("/mentor?mode=explain&question_id=42&answered=1&from=question");
    expect(own.has("data-mentor-start")).toBe(false);
    expect(own.has("data-mentor-question-card")).toBe(true);
    await own.leave();
    h.server = "fails";
    const sheet = await door(42, "B");
    await sheet.tap("Neuer Chat");
    expect(sheet.has("data-mentor-start")).toBe(false);
  });
  it("without credits the field is locked: the crisis line of the 28 December release stands on the start page too", async () => {
    const free = await mentor();
    expect(free.has("data-mentor-start")).toBe(true);
    expect(free.has("data-crisis-line")).toBe(false);
    await free.leave();
    h.credits = { ...h.credits, state: "none", credits_left: 0, sources: ["none"] };
    await reload();
    const locked = await mentor();
    expect(locked.has("data-mentor-start")).toBe(true);
    expect(locked.has("data-crisis-line")).toBe(true);
  });
  it("the own mistake was answered, also after a question that was not", async () => {
    const own = await mentor("/mentor?mode=explain&question_id=42&answered=0&from=question");
    await own.tap("Neue Frage besprechen");
    own.starter("own_mistake")!.click();
    await settle();
    expect(requests()[0]).toMatchObject({ question_id: 63875, selected_option_text: "Muskelatrophie", answered: true, entry: "question" });
  });
  it("a question that was let go does not come back with a reload", async () => {
    const own = await mentor("/mentor?mode=explain&question_id=42&answered=1&from=question");
    await own.tap("Neue Frage besprechen");
    expect(page.location.pathname + page.location.search).toBe("/mentor");
    expect(own.has("data-mentor-start")).toBe(true);
  });
  it("Neuer Chat after the own mistake leads back to the start page, for the next reload too", async () => {
    const own = await mentor();
    own.starter("own_mistake")!.click();
    await settle();
    expect(page.location.search).toContain("question_id=63875");
    await own.tap("Neuer Chat");
    expect(own.has("data-mentor-start")).toBe(true);
    expect(own.has("data-mentor-question-card")).toBe(false);
    expect(page.location.pathname + page.location.search).toBe("/mentor");
    await own.comeBack();
    expect(own.answers()).toEqual([]);
    own.starter("topic")!.click();
    await settle();
    const { client_request_id, ...typed } = requests()[1];
    expect(client_request_id).not.toBe(requests()[0].client_request_id);
    expect(typed).toEqual({ message: "Welche Stadien nach Fontaine gelten als kritische Ischämie?", lang: "de", mode: "facts", entry: "nav" });
  });
  it("Neuer Chat keeps a question that came from its card", async () => {
    const own = await mentor("/mentor?mode=explain&question_id=42&answered=1&from=question");
    await own.write(WHY);
    await own.tap("Senden");
    await own.tap("Neuer Chat");
    expect(own.has("data-mentor-question-card")).toBe(true);
    expect(page.location.search).toContain("question_id=42");
  });
  it("a new conversation starts in the mode that also searches the bank, now that the mode row is hidden", async () => {
    const own = await mentor();
    own.starter("today")!.click();
    await settle();
    await own.tap("Neuer Chat");
    await own.write("Was ist Klonus?");
    await own.tap("Senden");
    expect(requests().map((r) => r.mode)).toEqual(["study", "facts"]);
  });
  it("Zurück zur Frage names the exam of the question", async () => {
    const own = await mentor();
    own.starter("own_mistake")!.click();
    await settle();
    await own.tap("Zur Frage zurück");
    expect(h.pushed).toEqual(["/quiz?from=mentor&examSource=kmp_innsbruck&questionId=63875"]);
  });
  it("no starter under the finger before the older chat is there; shown counts a page that stood, once", async () => {
    let arrive = () => {};
    h.historyWait = new Promise((r) => { arrive = r; });
    h.latest = { conversation_id: "c0", messages: [{ id: "1", role: "user", text: "alt" }, { id: "2", role: "assistant", text: "ALTE ANTWORT" }] };
    let own = await mentor();
    expect(own.has("data-mentor-start")).toBe(true);
    expect(own.has("data-mentor-starter")).toBe(false);
    await sleep(1_100);
    arrive();
    await settle();
    expect(own.text()).toContain("ALTE ANTWORT");
    expect(h.tracked).not.toContain("mentor_start_shown");
    await own.leave();
    h.latest = null; h.historyWait = null; page.sessionStorage.clear();
    own = await mentor();
    expect(own.starter("own_mistake")).toBeDefined();
    await sleep(1_100);
    own.starter("topic")!.click();
    await settle();
    await own.tap("Neuer Chat");
    await sleep(1_100);
    expect(h.tracked.filter((name) => name === "mentor_start_shown")).toHaveLength(1);
  });
});

describe("both switches off: the page of before, also in what it asks and what it leaves in the address", () => {
  it("a question let go, a message, Neuer Chat, back from another app", async () => {
    h.help = { card: false, start: false, way: "none" };
    const own = await mentor("/mentor?mode=explain&question_id=42&answered=0&from=question");
    await own.tap("Neue Frage besprechen");
    expect(own.has("data-mentor-start")).toBe(false);
    expect(page.location.search).toBe("?mode=explain&question_id=42&answered=0&from=question");
    await own.write("Und die Frist?");
    await own.tap("Senden");
    expect(requests().map(({ message, mode, entry, question_id }) => [message, mode, entry, question_id])).toEqual([["Und die Frist?", "facts", "question", undefined]]);
    expect(h.asked).toEqual(["latest"]);
    await own.tap("Neuer Chat");
    expect(own.answers()).toEqual([]);
    await own.comeBack();
    expect(h.asked).toEqual(["latest", "latest"]);
    expect(own.answers()).toHaveLength(1);
  });
});
