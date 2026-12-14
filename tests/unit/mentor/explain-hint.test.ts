// a-explain-button-u2u4-1214, U2 (SPEC R11, acceptance 4 hint half): the one-time hint.
import React, { createElement } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });
beforeAll(() => vi.stubGlobal("React", React));
import {
  EXPLAIN_HINT_MAX_CARDS, explainHintKey, hintOnCard, markExplainHint, readExplainHint, resetExplainHintSession,
} from "@/components/mentor/entries/explain-hint";
import { ExplainHint } from "@/components/mentor/entries/ExplainHint";

function store(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m };
}
const U = "user-1";

describe("explain hint state (R11)", () => {
  beforeEach(() => resetExplainHintSession());
  it("is keyed by user", () => { expect(explainHintKey(U)).toBe("medpruef:explain-hint:user-1"); });
  it("a fresh learner has no record: the hint is due and the first card is counted", () => {
    const s = store();
    expect(readExplainHint(U, s)).toEqual({ state: "new", cards: 0 });
    const r = hintOnCard(U, 7, s);
    expect(r).toEqual({ show: true });
    expect(JSON.parse(s.m.get(explainHintKey(U))!)).toEqual({ state: "new", cards: 1 });
  });
  it("shows on three cards, then retires on the fourth without showing", () => {
    const s = store();
    expect(EXPLAIN_HINT_MAX_CARDS).toBe(3);
    expect([1, 2, 3].map((id) => hintOnCard(U, id, s).show)).toEqual([true, true, true]);
    expect(hintOnCard(U, 4, s).show).toBe(false);
    expect(readExplainHint(U, s)).toEqual({ state: "retired", cards: 3 });
    expect(hintOnCard(U, 5, s).show).toBe(false);
  });
  it("the same card twice (rerender or remount) counts once", () => {
    const s = store();
    hintOnCard(U, 9, s); hintOnCard(U, 9, s);
    expect(readExplainHint(U, s)?.cards).toBe(1);
  });
  it("never shows again after one tap or Verstanden", () => {
    for (const how of ["used", "dismissed"] as const) {
      const s = store();
      hintOnCard(U, 1, s);
      markExplainHint(U, how, s);
      expect(readExplainHint(U, s)?.state).toBe(how);
      for (const id of [1, 2, 3, 99]) expect(hintOnCard(U, id, s).show).toBe(false);
    }
  });
  it("a used state survives a corrupt or foreign write, and bad JSON reads as new", () => {
    expect(readExplainHint(U, store({ [explainHintKey(U)]: "{oops" }))).toEqual({ state: "new", cards: 0 });
    expect(readExplainHint(U, store({ [explainHintKey(U)]: JSON.stringify({ state: "weird", cards: -3 }) }))).toEqual({ state: "new", cards: 0 });
  });
  it("blocked storage: no hint, no throw", () => {
    const blocked = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(readExplainHint(U, blocked)).toBeNull();
    expect(hintOnCard(U, 1, blocked).show).toBe(false);
    expect(() => markExplainHint(U, "used", blocked)).not.toThrow();
  });
  it("an empty user id never shows", () => { expect(hintOnCard("", 1, store()).show).toBe(false); });
});

describe("ExplainHint render", () => {
  const html = (p: Record<string, unknown>) => renderToStaticMarkup(createElement(ExplainHint, { lang: "de", visible: true, onDismiss: () => {}, ...p } as never));
  it("an inline coachmark with the spec line and a Verstanden control, not a dialog", () => {
    const de = html({});
    expect(de).toContain("Frage unklar? Tippen Sie auf „Frage erklären“.");
    expect(de).toContain("Verstanden");
    expect(de).toContain("data-explain-hint");
    expect(de).not.toContain("role=\"dialog\"");
    expect(html({ lang: "en" })).toContain("Got it");
  });
  it("renders nothing while not visible", () => { expect(html({ visible: false })).toBe(""); });
});
