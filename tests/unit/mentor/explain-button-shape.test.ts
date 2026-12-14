// a-explain-button-u2u4-1214, U2 (SPEC R8 to R10, R12, acceptance 2 unit half and acceptance 1 card half):
// one button, two moments, never in exam mode, flag off = today's card.
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });

// The real link renders only after mount; capture the props MentorQuestionEntry hands to it.
vi.mock("@/components/mentor/entries/MentorEntryLink", () => ({
  MentorEntryLink: (props: Record<string, unknown>) => React.createElement("i", { "data-props": JSON.stringify(props) }),
}));
vi.mock("@/lib/tracker", () => ({ trackEvent: vi.fn() }));

import { ExplainQuestionButton, explainButtonShape, type ExplainButtonShapeInput } from "@/components/mentor/entries/ExplainQuestionButton";
import { MentorQuestionEntry, type MentorQuestionEntryProps } from "@/components/mentor/entries/MentorQuestionEntry";
import { entryT, type EntryCopyKey } from "@/components/mentor/entries/entry-copy";
import { a39T } from "@/components/mentor/a39-copy";

beforeAll(() => vi.stubGlobal("React", React));

const base: ExplainButtonShapeInput = { on: true, mentorEntry: true, examMode: false, answered: false, wasCorrect: null, placement: "stem" };

describe("explainButtonShape (R8)", () => {
  it("stem placement shows only before answering, with the before draft", () => {
    expect(explainButtonShape(base)).toMatchObject({ moment: "before_answer", draftKey: "explain_draft_before" });
    expect(explainButtonShape({ ...base, answered: true })).toBeNull();
  });
  it("answer placement shows only after answering; the draft follows the outcome", () => {
    const a = { ...base, placement: "answer" as const, answered: true };
    expect(explainButtonShape({ ...a, answered: false })).toBeNull();
    expect(explainButtonShape({ ...a, wasCorrect: false })).toMatchObject({ moment: "after_answer", draftKey: "starter_wrong" });
    expect(explainButtonShape({ ...a, wasCorrect: true })).toMatchObject({ moment: "after_answer", draftKey: "starter_steps" });
    expect(explainButtonShape({ ...a, wasCorrect: null })).toMatchObject({ moment: "after_answer", draftKey: "starter_steps" });
  });
  it("exactly one of the two placements is visible at any time", () => {
    for (const answered of [false, true]) for (const wasCorrect of [true, false, null]) {
      const shown = (["stem", "answer"] as const).filter((placement) => explainButtonShape({ ...base, answered, wasCorrect, placement }));
      expect(shown).toHaveLength(1);
    }
  });
  it("never in exam mode, without a mentor entry, or with the flag off (acceptance 1 and 2)", () => {
    for (const placement of ["stem", "answer"] as const) for (const answered of [false, true]) {
      const p = { ...base, placement, answered };
      expect(explainButtonShape({ ...p, examMode: true })).toBeNull();
      expect(explainButtonShape({ ...p, mentorEntry: false })).toBeNull();
      expect(explainButtonShape({ ...p, on: false })).toBeNull();
    }
  });
});

describe("ExplainQuestionButton render", () => {
  const html = (p: Record<string, unknown>) => renderToStaticMarkup(createElement(ExplainQuestionButton, { questionId: 42, lang: "de", placement: "stem", answered: false, examMode: false, on: true, ...p } as never));
  it("one data-explain-button with the DE and EN label, 44 px tall class, and no data-mentor-entry", () => {
    const de = html({});
    expect((de.match(/data-explain-button/g) ?? []).length).toBe(1);
    expect(de).toContain("Frage erklären");
    expect(de).toContain("min-h-11");
    expect(de).not.toContain("data-mentor-entry");
    const en = html({ lang: "en" });
    expect(en).toContain("Explain this question");
    expect(html({ lang: "ar" })).toContain("Explain this question");
  });
  it("renders nothing for the flag off, exam mode and the wrong moment", () => {
    expect(html({ on: false })).toBe("");
    expect(html({ examMode: true })).toBe("");
    expect(html({ answered: true })).toBe("");
    expect(html({ placement: "answer" })).toBe("");
  });
  it("U3: the tap opens the sheet (a button with a dialog popup, no navigation); the sheet is not in the markup until tapped", () => {
    const de = html({});
    expect(de).toMatch(/<button[^>]*type="button"[^>]*data-explain-button="stem"/);
    expect(de).toContain('aria-haspopup="dialog"');
    expect(de).not.toContain("href=");
    expect(de).not.toContain("data-explain-sheet");
  });
});

describe("MentorQuestionEntry swap (R9)", () => {
  const props = (html: string) => [...html.matchAll(/data-props="([^"]*)"/g)].map((m) => JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&")));
  const render = (p: Partial<MentorQuestionEntryProps> & { explain?: boolean }) =>
    renderToStaticMarkup(createElement(MentorQuestionEntry, { questionId: 42, wasCorrect: false, answered: true, placement: "answer", lang: "de", v2: false, ...p } as MentorQuestionEntryProps));
  it("flag off: today's entries, untouched (answer and explanation placements)", () => {
    for (const placement of ["answer", "explanation", "erklaerung"] as const) {
      expect(render({ placement, explain: false })).toBe(render({ placement }));
    }
    expect(props(render({ explain: false }))).toHaveLength(1);
    expect(render({ explain: false })).not.toContain("data-explain-button");
  });
  it("flag on: explanation and erklaerung render nothing, answer renders the explain button, no old entry", () => {
    expect(render({ placement: "explanation", explain: true })).toBe("");
    expect(render({ placement: "erklaerung", explain: true })).toBe("");
    const html = render({ placement: "answer", explain: true });
    expect((html.match(/data-explain-button/g) ?? []).length).toBe(1);
    expect(props(html)).toHaveLength(0);
    expect(html).not.toContain("data-mentor-entry");
  });
  it("flag on: exam mode and an unanswered card render nothing; the wrong draft is chosen by the shape", () => {
    expect(render({ placement: "answer", explain: true, examMode: true })).toBe("");
    expect(render({ placement: "answer", explain: true, answered: false })).toBe("");
    expect(explainButtonShape({ ...base, placement: "answer", answered: true, wasCorrect: false })?.draftKey).toBe("starter_wrong");
    expect(a39T("starter_wrong", "de")).toBe("Warum ist meine Antwort falsch?");
  });
});

describe("QuestionCard gets one import and one mount line only (NOTES.md rule 5)", () => {
  const src = readFileSync("src/components/QuestionCard.tsx", "utf8");
  it("names the button on exactly two lines (import, mount), the mount under the stem", () => {
    expect(src.split("\n").filter((l) => l.includes("ExplainQuestionButton")).length).toBe(2);
    expect(src).toMatch(/\{mentorEntry && <ExplainQuestionButton placement="stem"/);
    expect(src.indexOf("<ExplainQuestionButton")).toBeGreaterThan(src.indexOf("data-question-text"));
  });
});

describe("copy (R19)", () => {
  const KEYS: EntryCopyKey[] = ["explain_cta", "explain_draft_before", "hint_line", "hint_ok"];
  it("every new key has DE and EN, no dash, no exclamation mark", () => {
    for (const key of KEYS) for (const lang of ["de", "en"]) {
      const s = entryT(key, lang);
      expect(s.length).toBeGreaterThan(0);
      expect(s).not.toMatch(/[–—]/);
      expect(s).not.toContain("!");
    }
    expect(entryT("explain_cta", "de")).not.toBe(entryT("explain_cta", "en"));
  });
  it("the copy is the spec text verbatim", () => {
    expect(entryT("explain_cta", "de")).toBe("Frage erklären");
    expect(entryT("explain_cta", "en")).toBe("Explain this question");
    expect(entryT("explain_draft_before", "de")).toBe("Was wird in dieser Frage gefragt? Bitte erklären Sie die Begriffe, ohne die Lösung zu verraten.");
    expect(entryT("explain_draft_before", "en")).toBe("What is this question asking? Please explain the terms without giving away the answer.");
    expect(entryT("hint_ok", "de")).toBe("Verstanden");
    expect(entryT("hint_ok", "en")).toBe("Got it");
  });
});
