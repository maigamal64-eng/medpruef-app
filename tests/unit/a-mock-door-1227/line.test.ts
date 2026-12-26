import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import MockDoorLine from "@/components/quiz/MockDoorLine";
import { MOCK_DOOR_COPY, mockDoorLang } from "@/lib/mock-door/copy";
import { isAllowedEvent, sanitizeEventData } from "@/lib/analytics-events";

(globalThis as { React?: unknown }).React = React;
const noop = () => {};
const html = (lang: "de" | "en" | "ar", bank = "kenntnispruefung") => renderToStaticMarkup(React.createElement(MockDoorLine, { lang, bank, place: "open_practice", alreadyShown: false, onShown: noop, onOpen: noop, onClose: noop }));
const page = readFileSync("src/app/quiz/page.tsx", "utf8");

describe("the line", () => {
  it("links to the existing mock exam entry of the bank", () => {
    expect(html("de")).toContain('href="/exam?examSource=kenntnispruefung"');
    expect(html("en", "kmp_innsbruck")).toContain('href="/exam?examSource=kmp_innsbruck"');
  });
  it("names the exam, the mock exam and Pro in every language, and can be closed", () => {
    for (const lang of ["de", "en", "ar"] as const) {
      const out = html(lang);
      expect(out).toContain("SIP4a / SIP5a Wien"); expect(out).toContain("Pro");
      expect(out).toContain(`aria-label="${MOCK_DOOR_COPY[lang].close}"`);
      expect(out).toContain(MOCK_DOOR_COPY[lang].cta);
    }
    expect(html("ar")).toContain('dir="rtl"');
  });
  it("no price, no countdown, no promise, no dash", () => {
    const all = JSON.stringify(MOCK_DOOR_COPY);
    expect(all).not.toMatch(/[—–€!]|EUR|\d|bestehen|bestanden|pass\b|passing|nur noch|only today|هتنجح/i);
  });
  it("sits in the page: never fixed, sticky, a dialog or an overlay", () => {
    expect(html("de")).not.toMatch(/fixed|sticky|absolute|role="dialog"|z-\[/);
  });
  it("reads Arabic only for a learner who chose Arabic", () => {
    expect(mockDoorLang("ar", "en")).toBe("ar"); expect(mockDoorLang("tr", "en")).toBe("en"); expect(mockDoorLang("de", "de")).toBe("de");
  });
});

describe("events", () => {
  it("shown, open and close are allowed and carry place and exam only", () => {
    for (const e of ["mock_door_shown", "mock_door_open", "mock_door_close"]) {
      expect(isAllowedEvent(e)).toBe(true);
      expect(sanitizeEventData(e, { place: "round_end", exam: "kenntnispruefung", saved: 12, userId: "x" })).toEqual({ place: "round_end", exam: "kenntnispruefung" });
    }
  });
});

describe("the quiz page", () => {
  const between = (a: string, b: string) => { const i = page.indexOf(a); return page.slice(i, page.indexOf(b, i)); };
  it("question 11 never waits for the line: Next and the question load do not know it", () => {
    expect(between("const advance = useCallback", "const advanceRef")).not.toMatch(/door/i);
    expect(between("const fetchQuestion = useCallback", "const advance = useCallback").split("// a-mock-door-1227")[0]).not.toMatch(/door/i);
  });
  it("stands below the question and its actions: above the empty Next slot before the answer, below the button after it", () => {
    const [actions, before, slot, after] = ["layout=\"row\"", "{!answered && doorLine}", "data-quiz-footer>", "{answered && doorLine}"].map((x) => page.indexOf(x));
    expect(page.indexOf("<QuestionCard")).toBeGreaterThan(0);
    expect(actions).toBeGreaterThan(page.indexOf("<QuestionCard"));
    expect(before).toBeGreaterThan(actions); expect(slot).toBeGreaterThan(before); expect(after).toBeGreaterThan(slot);
  });
  it("tells the line only about answers the server confirmed", () => {
    expect(page).toContain("if (!revealedWithoutAttempt) noteDoorAnswer(data.saved)");
    expect(page).toContain('noteDoorAnswer(outcome.state === "saved")');
  });
});
