/** assistant-1225, SPEC section 3: the door, the panel and where they stand on the card, as markup. */
import React, { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ help: { card: true, start: false, way: "chat" as string } }));
vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/quiz", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/ai-help/useAiHelp", async (orig) => ({ ...(await orig<typeof import("@/lib/ai-help/useAiHelp")>()), useAiHelp: () => h.help }));
vi.mock("@/components/email-confirm/EmailConfirmLine", () => ({ default: (p: { lineText?: string }) => React.createElement("i", { "data-confirm": p.lineText ?? "" }) }));

import QuestionCard from "@/components/QuestionCard";
import { AiHelpFooterRow } from "@/components/ai-help/AiHelpDoor";
import { AiHelpPanel, type AiHelpPanelProps } from "@/components/ai-help/AiHelpPanel";
import { publishCardHelp } from "@/components/ai-help/card-channel";
import { createHelpThread, type HelpState, type HelpThread } from "@/components/ai-help/help-thread";
import { MentorQuestionEntry } from "@/components/mentor/entries/MentorQuestionEntry";
import { QuizFooterAction } from "@/components/QuizChrome";
import { ToastProvider } from "@/components/ui";
import { t } from "@/lib/i18n";

const html = (el: React.ReactElement) => renderToStaticMarkup(createElement(ToastProvider, null, el));
beforeEach(() => { h.help = { card: true, start: false, way: "chat" }; });

const OPTIONS = [{ text: "Lithium", correct: true }, { text: "Aspirin", correct: false }];
const base: HelpState = { turns: [], pending: null, failure: null, noStored: false, lang: "de", draft: "" };
const threadOf = (state: Partial<HelpState>): HelpThread => {
  const idle = createHelpThread({ questionId: 42, topic: "x", uiLang: "de", selected: [], firstPrompt: "", post: async () => ({ status: 500, body: null, retryAfter: null }), readStored: async () => null, offline: () => false, now: () => 0, track: () => {} });
  const fixed = { ...base, ...state };
  return { ...idle, get: () => fixed };
};
const turn = (p: Partial<HelpState["turns"][number]> = {}) => ({ id: 1, kind: "why" as const, ask: null, text: "**Aspirin passt hier nicht.**\n\n- Erstens\n- Zweitens\n\nMerksatz: Kurz.", lang: "de" as const, stored: false, vote: null, ...p });
const panel = (state: Partial<HelpState>, p: Partial<AiHelpPanelProps> = {}) =>
  html(createElement(AiHelpPanel, { active: true, lang: "de", questionId: 42, topic: "x", options: OPTIONS, selected: [1], way: "chat", focusKey: 0, onReport: () => {}, onSheet: () => {}, thread: threadOf(state), ...p }));

describe("3.1 the footer row", () => {
  const next = createElement(QuizFooterAction, { lang: "de", mode: "next", onPress: () => {} });
  const row = (lang = "de") => html(createElement(AiHelpFooterRow, { questionId: 42, lang }, next));
  it("switch off: exactly the button that was there", () => {
    h.help = { card: false, start: false, way: "chat" };
    const leave = publishCardHelp({ questionId: 42, outcome: "wrong", opened: null, open: () => {} });
    expect(row()).toBe(html(next));
    leave();
  });
  it("the door stands left of the next button, same height, with a name that makes sense alone", () => {
    const leave = publishCardHelp({ questionId: 42, outcome: "wrong", opened: null, open: () => {} });
    const out = row();
    expect(out).toContain("data-ai-help-row");
    expect(out.indexOf("data-ai-help-door")).toBeLessThan(out.indexOf("Nächste Frage"));
    expect(out).toMatch(/<button[^>]*type="button"[^>]*data-ai-help-door="why"[^>]*aria-label="Warum falsch\? Erklärung zu Ihrer Antwort"/);
    expect(out).toContain("h-[52px]");
    expect(out).toContain("whitespace-nowrap");
    expect(row("en")).toContain("Why wrong?");
    leave();
  });
  it("another question's card, or no way: only the next button, still in the sticky row", () => {
    const leave = publishCardHelp({ questionId: 7, outcome: "wrong", opened: null, open: () => {} });
    expect(row()).not.toContain("data-ai-help-door");
    leave();
    h.help = { card: true, start: false, way: "none" };
    const same = publishCardHelp({ questionId: 42, outcome: "wrong", opened: null, open: () => {} });
    expect(row()).not.toContain("data-ai-help-door");
    expect(row()).toContain("Nächste Frage");
    same();
  });
  it("credits: the door says that a dialog opens", () => {
    h.help = { card: true, start: false, way: "credits" };
    const leave = publishCardHelp({ questionId: 42, outcome: "right", opened: null, open: () => {} });
    expect(row()).toContain('aria-haspopup="dialog"');
    leave();
  });
});

describe("the row while the cookie question is open (walk of 26 Dec)", () => {
  it("stands above the bar at every width, and only this row", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const at = css.indexOf(".mp-cookie-visible .mp-quiz-sticky-next:has([data-ai-help-row])");
    expect(at).toBeGreaterThan(css.indexOf("  .mp-quiz-sticky-next:has([data-ai-help-row]) {"));
    expect(css.slice(at, css.indexOf("}", at))).toContain("bottom: calc(var(--mp-bottom-nav-h, 0px) + var(--mp-cookie-h, 96px))");
    // Not inside a media query: the line before the rule and its comment closes one.
    expect(css.slice(0, at).split("{").length).toBe(css.slice(0, at).split("}").length);
  });
});

describe("3.3 the panel with Pro", () => {
  it("waiting: the strip, one line and a quiet skeleton; no field, no chips", () => {
    const out = panel({ pending: { id: 1, kind: "why", ask: null, stored: false } });
    expect(out).toContain("Ihre Wahl:");
    expect(out).toContain("Aspirin");
    expect(out).toContain("Richtig:");
    expect(out).toContain("Ihre Antwort wird mit der richtigen verglichen");
    expect(out).not.toContain("<input");
    expect(out).not.toContain("Merksatz");
  });
  it("the heading takes focus and nothing scrolls inside the panel", () => {
    const out = panel({ turns: [turn()] });
    expect(out).toMatch(/<h3[^>]*tabindex="-1"[^>]*data-ai-help-heading/i);
    expect(out).not.toMatch(/overflow-y-auto|max-h-/);
  });
  it("answer: trust line, report, vote, chips and the own question; nothing is sold", () => {
    const out = panel({ turns: [turn()] });
    expect(out).toContain("<strong");
    expect(out).not.toContain("**");
    for (const s of ["KI-generiert, kann Fehler enthalten.", "Falsch? Frage melden", "Hat das geholfen?", "Einfacher erklären", "Merksatz", "Was könnte als Nächstes gefragt werden?", "Als Lernnotiz speichern"]) expect(out).toContain(s);
    expect(out).toMatch(/<input[^>]*aria-label="Eigene Frage zu dieser Karte stellen"/);
    expect(out).not.toMatch(/kostenlos|pricing|Pro\b/);
    for (const button of out.match(/<button[^>]*data-ai-help-(?:vote|chip)[^>]*>/g) ?? []) expect(button).toMatch(/min-h-11/);
    expect((out.match(/data-ai-help-vote/g) ?? []).length).toBe(2);
    expect((out.match(/data-ai-help-chip/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });
  it("voted: thanks instead of the buttons", () => {
    const out = panel({ turns: [turn({ vote: "yes" })] });
    expect(out).toContain("Danke");
    expect(out).not.toContain("data-ai-help-vote");
  });
  it("after a right answer only the right one stands in the strip", () => {
    const out = panel({ turns: [turn()] }, { selected: [0] });
    expect(out).not.toContain("Ihre Wahl:");
    expect(out).toContain("Richtig:");
  });
  it("an Arabic answer reads from the right, the option texts stay German", () => {
    const out = panel({ turns: [turn(), turn({ id: 2, kind: "language", ask: "بالعربي", text: "الإجابة غلط عشان Lithium", lang: "ar" })], lang: "ar" });
    expect(out).toMatch(/<div[^>]*lang="ar"[^>]*dir="rtl"/);
    expect(out).toMatch(/<dd[^>]*lang="de"[^>]*dir="ltr"/);
    expect(out).toContain("Auf Deutsch");
  });
  it("a failure is a system message with a retry, never an answer", () => {
    const out = panel({ failure: { kind: "server", retryable: true, resetAt: null } });
    expect(out).toContain("Technisches Problem bei der KI-Erklärung.");
    expect(out).toContain("Erneut versuchen");
    expect(out).not.toContain("Hat das geholfen?");
  });
});

describe("faults of the card test (T1)", () => {
  const failure = { kind: "server", retryable: true, resetAt: null } as const;
  it("T1-06: a failed follow up stands between the conversation and the field, right at the field", () => {
    const out = panel({ turns: [turn()], failure, draft: "Und Heparin?" });
    const alert = out.indexOf("Technisches Problem bei der KI-Erklärung.");
    expect(alert).toBeGreaterThan(out.indexOf('data-ai-help-chip="examiner"'));
    expect(alert).toBeLessThan(out.indexOf("<input"));
    expect(out.slice(alert, out.indexOf("<input"))).not.toContain("data-ai-help-chip");
    expect(out).toContain('value="Und Heparin?"');
  });
  it("T1-05: the panel stays mounted on the other tabs", () => {
    const src = readFileSync("src/components/QuestionCard.tsx", "utf8");
    expect(src).toMatch(/\{aiEverOpened && \(\s*<div className=\{activeVisible === "ki" \? "pt-4 animate-fade-in" : "hidden"\}>\s*\{cardHelp\.panel \?/);
  });
  it("T1-09: long German words break inside the column, in the answer and in the strip", () => {
    const out = panel({ turns: [turn()] });
    expect(out).toMatch(/<div lang="de" dir="ltr" class="[^"]*min-w-0[^"]*hyphens-auto[^"]*\[overflow-wrap:anywhere\]/);
    expect(out).toMatch(/<dd lang="de" dir="ltr" class="[^"]*min-w-0[^"]*hyphens-auto[^"]*\[overflow-wrap:anywhere\]/);
  });
  it("T1-15: nothing is cut: the tab area ends its reveal at 1000 px with hidden overflow, which the panel lifts", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/\.animate-slide-reveal \{[^}]*overflow: hidden/);
    expect(css).toMatch(/\.animate-slide-reveal:has\(\[data-ai-help-panel\]\) \{ max-height: none !important; overflow: visible; \}/);
    expect(panel({ turns: [turn()] })).toContain("data-ai-help-panel");
  });
  it("T1-16: everything that can be tapped is at least 44 px high", () => {
    const all = [panel({ turns: [turn()] }), panel({ failure }), panel({ noStored: true }, { way: "credits" }), panel({ noStored: true }, { way: "none" })].join("");
    for (const tag of all.match(/<(?:button|a|input) [^>]*>/g) ?? []) if (!tag.includes("bg-[var(--mp-viridian)]/10")) expect(tag, tag).toMatch(/min-h-11/);
    // The note button has its own small size; the panel lifts it.
    expect(all).toContain("[&amp;_button]:min-h-11");
  });
});

describe("3.4 to 3.6 the panel without Pro", () => {
  it("credits, no stored text: the honest line and the mentor, not the bank text again", () => {
    const out = panel({ noStored: true }, { way: "credits" });
    expect(out).toContain("Für diese Frage ist noch keine KI-Erklärung hinterlegt.");
    expect(out).toContain("Vom KI-Mentor erklären lassen");
    expect(out).not.toContain("<input");
    expect(out).not.toMatch(/kostenlos|pricing/);
  });
  it("credits, stored text: the text with its trust line, and the mentor", () => {
    const out = panel({ turns: [turn({ stored: true, text: "Gespeichert." })] }, { way: "credits" });
    expect(out).toContain("Gespeichert.");
    expect(out).toContain("KI-generiert, kann Fehler enthalten.");
    expect(out).toContain("Vom KI-Mentor erklären lassen");
    expect(out).not.toContain("Einfacher erklären");
  });
  it("T1-03, confirm: the text or the honest line first, the mail line below it, nothing sold", () => {
    const none = panel({ noStored: true }, { way: "confirm" });
    expect(none.indexOf("noch keine KI-Erklärung")).toBeGreaterThan(0);
    expect(none.indexOf("data-confirm")).toBeGreaterThan(none.indexOf("noch keine KI-Erklärung"));
    const text = panel({ turns: [turn({ stored: true, text: "Gespeichert." })] }, { way: "confirm" });
    expect(text.indexOf("data-confirm")).toBeGreaterThan(text.indexOf("Gespeichert."));
    for (const out of [none, text]) expect(out).not.toMatch(/pricing|KI-Mentor erklären/);
    expect(panel({ pending: { id: 1, kind: "why", ask: null, stored: true } }, { way: "confirm" })).not.toContain("data-confirm");
  });
  it("T1-03, credits: the offer stands below the whole text", () => {
    const out = panel({ turns: [turn({ stored: true, text: "Gespeichert." })] }, { way: "credits" });
    expect(out.indexOf("Vom KI-Mentor erklären lassen")).toBeGreaterThan(out.indexOf("Gespeichert."));
  });
  it("a failed look up still leaves the way to the mentor open", () => {
    const out = panel({ failure: { kind: "network", retryable: true, resetAt: null } }, { way: "credits" });
    expect(out).toContain("Erneut versuchen");
    expect(out).toContain("Vom KI-Mentor erklären lassen");
    expect(out).not.toContain("noch keine KI-Erklärung");
  });
  it("T1-08: a stored text in the other language says which language it is in", () => {
    expect(panel({ turns: [turn({ stored: true, lang: "en" })] }, { way: "none" })).toContain("Dieser Text liegt nur auf Englisch vor.");
    expect(panel({ turns: [turn({ stored: true, lang: "de" })] }, { way: "none", lang: "en" })).toContain("This text is available in German only.");
    expect(panel({ turns: [turn({ stored: true, lang: "de" })] }, { way: "none" })).not.toContain("liegt nur auf");
    // A personal answer in the learner's language was asked for; it needs no note.
    expect(panel({ turns: [turn({ lang: "en" })] })).not.toContain("liegt nur auf");
  });
  it("none: a stored text alone, or the honest line with one link", () => {
    expect(panel({ turns: [turn({ stored: true })] }, { way: "none" })).not.toContain("pricing");
    const out = panel({ noStored: true }, { way: "none" });
    expect((out.match(/href="\/pricing/g) ?? []).length).toBe(1);
    expect(out).toContain("Mehr über Pro");
  });
});

describe("3.2 on the card", () => {
  const MCQ = { id: 42, topic: "Innere Medizin", question: "Q?", answer: "Lithium", explanation: "x", difficulty: 2, exam_dates: [], options: OPTIONS };
  const card = (p: Record<string, unknown>) => html(createElement(QuestionCard, { question: MCQ, questionNumber: 1, totalQuestions: 20, lang: "de", hideActions: true, mentorEntry: true, ...p } as never));
  it("the old entries are gone after the answer, with either button flag", () => {
    for (const placement of ["answer", "explanation", "erklaerung"]) for (const explain of [true, false]) {
      expect(renderToStaticMarkup(createElement(MentorQuestionEntry, { questionId: 42, wasCorrect: false, answered: true, placement, lang: "de", explain } as never))).toBe("");
    }
  });
  it("before the answer and in the simulation the card is the one of the switch off", () => {
    const on = [card({}), card({ examMode: true, initialSelected: [1] })];
    h.help = { card: false, start: false, way: "none" };
    expect(on).toEqual([card({}), card({ examMode: true, initialSelected: [1] })]);
  });
  it("the big files got the few lines the spec allows", () => {
    const cardSrc = readFileSync("src/components/QuestionCard.tsx", "utf8");
    expect(cardSrc.split("\n").filter((l) => /useCardHelp|cardHelp\b/.test(l)).length).toBeLessThanOrEqual(8);
    const quiz = readFileSync("src/app/quiz/page.tsx", "utf8");
    expect(quiz.split("\n").filter((l) => l.includes("AiHelpFooterRow")).length).toBe(3);
    expect(readFileSync("src/app/exam/page.tsx", "utf8")).not.toContain("AiHelpFooterRow");
  });
  it("the row is sticky at every width only while the switch is on", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/@media \(min-width: 1024px\) \{\s*\.mp-quiz-sticky-next:has\(\[data-ai-help-row\]\)/);
  });
});

describe("review 1", () => {
  it("finding 3: a stored text that stands in for Pro is read with its reason, and nothing is offered that would fail too", () => {
    const out = panel({ turns: [turn({ stored: true, text: "Gespeichert." })], failure: { kind: "daily_limit", retryable: false } as HelpState["failure"] });
    expect(out).toContain("Gespeichert.");
    expect(out).toContain("KI-Erklärung");
    expect(out).not.toContain("Erklärung zu Ihrer Antwort");
    expect(out).not.toContain("data-ai-help-chip");
    expect(out).not.toContain("<form");
    const reason = out.indexOf(t("a23_ai_err_daily", "de"));
    expect(out.indexOf("Gespeichert.")).toBeLessThan(reason);
  });
  it("finding 5: no mentor sheet is offered where none may open (exam review)", () => {
    const state = { turns: [turn({ stored: true })] };
    expect(panel(state, { way: "credits" })).toContain("Vom KI-Mentor erklären lassen");
    expect(panel(state, { way: "credits", onSheet: undefined })).not.toContain("Vom KI-Mentor erklären lassen");
    expect(readFileSync("src/components/QuestionCard.tsx", "utf8")).toContain("sheetAllowed: mentorEntry");
  });
});
