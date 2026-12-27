/**
 * assistant-1225, SPEC sections 2 and 9.1: with every switch off the answered card, the AI tab, the quiz
 * footer and the explain sheet render exactly what they rendered before. The hashes were recorded on the
 * code before the card part was written; a change here means a learner without the switch sees something new.
 */
import React, { createElement } from "react";
import { createHash } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/quiz", useSearchParams: () => new URLSearchParams() }));

import QuestionCard from "@/components/QuestionCard";
import AIChatAssistant from "@/components/AIChatAssistant";
import MentorChatScreen from "@/components/mentor/MentorChatScreen";
import { MentorQuestionEntry } from "@/components/mentor/entries/MentorQuestionEntry";
import { QuizFooterAction } from "@/components/QuizChrome";
import { ToastProvider } from "@/components/ui";

const mark = (html: string) => `${html.length}:${createHash("sha256").update(html).digest("hex").slice(0, 16)}`;
const render = (el: React.ReactElement) => mark(renderToStaticMarkup(createElement(ToastProvider, null, el)));

const MCQ = {
  id: 42, topic: "Innere Medizin", question: "Welches Medikament ist richtig?", answer: "Lithium", explanation: "**Lithium** ist richtig.", difficulty: 2, exam_dates: ["2024-06-01"],
  options: [{ text: "Lithium", correct: true }, { text: "Aspirin", correct: false }, { text: "Ibuprofen", correct: false }, { text: "Heparin", correct: false }],
};
const MULTI = { ...MCQ, id: 43, options: MCQ.options.map((o, i) => ({ ...o, correct: i < 2 })) };
const OPEN = { ...MCQ, id: 44, options: undefined };
const card = (p: Record<string, unknown>) => createElement(QuestionCard, { question: MCQ, questionNumber: 1, totalQuestions: 20, lang: "de", hideActions: true, ...p } as never);

describe("all switches off: the card is the card of before", () => {
  it("before the answer, after a wrong, right and partly right one, in the review and in the simulation", () => {
    const seen = {
      before: render(card({ mentorEntry: true })),
      wrong: render(card({ mentorEntry: true, initiallyAnswered: true, initialSelected: [1] })),
      right: render(card({ mentorEntry: true, initiallyAnswered: true, initialSelected: [0] })),
      partly: render(card({ question: MULTI, mentorEntry: true, initiallyAnswered: true, initialSelected: [0, 2] })),
      english: render(card({ mentorEntry: true, initiallyAnswered: true, initialSelected: [1], lang: "en" })),
      open: render(card({ question: OPEN, mentorEntry: true, initiallyAnswered: true })),
      review: render(card({ initiallyAnswered: true, initialSelected: [1], hideFeedbackStrip: true })),
      simulation: render(card({ examMode: true, initialSelected: [1], hideFeedbackStrip: true })),
    };
    expect(seen).toMatchInlineSnapshot(`
      {
        "before": "4634:874e01b32c6ccbb2",
        "english": "13231:e5d8e79bde21bde6",
        "open": "9692:ee65bf5013b8537c",
        "partly": "13868:478f2a63d3043d45",
        "review": "12956:295bbb51f3ff8c8a",
        "right": "12817:b72e75f40c9c0851",
        "simulation": "4529:d247dc03d98efea0",
        "wrong": "13235:410169befe3c120b",
      }
    `);
  });
  it("the AI tab for Pro and for a free learner", () => {
    const ai = (p: Record<string, unknown>) => render(createElement(AIChatAssistant, { active: true, lang: "de", questionId: 42, questionText: "", answerText: "", topic: "Innere Medizin", ...p } as never));
    expect({ pro: ai({ userTier: "pro" }), free: ai({}), english: ai({ userTier: "pro", lang: "en" }) }).toMatchInlineSnapshot(`
      {
        "english": "2823:0ee23d43e97b908f",
        "free": "2727:c920bb793f5d9b59",
        "pro": "2798:b7d54d090ab799aa",
      }
    `);
  });
  it("the quiz footer button and the mentor entries", () => {
    const entry = (placement: string) => render(createElement(MentorQuestionEntry, { questionId: 42, wasCorrect: false, answered: true, placement, lang: "de", explain: true } as never));
    expect({
      next: render(createElement(QuizFooterAction, { lang: "de", mode: "next", onPress: () => {} })),
      finish: render(createElement(QuizFooterAction, { lang: "en", mode: "finish", onPress: () => {} })),
      answer: entry("answer"), explanation: entry("explanation"),
    }).toMatchInlineSnapshot(`
      {
        "answer": "529:29c6f0cc980c7303",
        "explanation": "0:e3b0c44298fc1c14",
        "finish": "533:ca19b3ae45188432",
        "next": "535:5e8ad05bee84e27c",
      }
    `);
  });
  it("the explain sheet's chat", () => {
    const sheet = { entry: { mode: "explain", entry: "question", questionId: 42, answered: true, draft: "Warum ist meine Antwort falsch?", selectedOptionText: "Aspirin" }, moment: "after_answer", onClose: () => {} };
    expect(render(createElement(MentorChatScreen, { sheet } as never))).toMatchInlineSnapshot(`"12758:215d9436c39a0a48"`);
  });
});
