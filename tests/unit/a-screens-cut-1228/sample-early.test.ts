import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANSWER_PAGES } from "@/lib/answer-pages/registry";
import AnswerPageView from "@/components/answer-pages/AnswerPageView";
import type { AnswerPage } from "@/lib/answer-pages/types";

(globalThis as { React?: unknown }).React = React;
vi.mock("next/navigation", () => ({
  usePathname: () => "/blog", useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => new URLSearchParams(),
}));

const PAGE = ANSWER_PAGES.find((p) => p.slug === "stichprobentest-faecher-fragen-vorbereitung")!;
const NOW = new Date("2026-12-28T09:00:00Z");
const render = (page: AnswerPage, lang: "de" | "en") => renderToStaticMarkup(React.createElement(AnswerPageView, { page, lang, now: NOW }));
const without = (page: AnswerPage): AnswerPage => { const copy = { ...page }; delete copy.sample_early; return copy; };
const BLOCK = /<section aria-labelledby="answer-sample".*?<\/section>/g;

beforeEach(() => { vi.stubEnv("ANSWER_PAGES_ENABLED", "true"); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("sample_early", () => {
  it("is set on the Stichprobentest article and the Vienna steps article (push plan, move 3), no exam-week guide", () => {
    expect(ANSWER_PAGES.filter((p) => p.sample_early !== undefined).map((p) => p.slug)).toEqual(["nostrifizierung-medizin-wien-ablauf-schritte", PAGE.slug]);
    expect(PAGE.sample_early).toBe(true);
    expect(PAGE.exam_week).toBeUndefined();
    expect(PAGE.bank).toBe("kmp_innsbruck");
    expect(PAGE.exams).toEqual(["stichprobentest"]);
  });

  it.each(["de", "en"] as const)("%s: one sample, right after the short answer", (lang) => {
    const html = render(PAGE, lang);
    expect(html.match(BLOCK)).toHaveLength(1);
    const between = html.slice(html.indexOf('id="answer-short"'), html.indexOf('<section aria-labelledby="answer-sample"'));
    expect(between).not.toContain("<h2");
    expect(html.indexOf('id="answer-sample"')).toBeGreaterThan(html.indexOf('id="answer-short"'));
    expect(html.indexOf('id="answer-sample"')).toBeLessThan(html.indexOf(PAGE.sections[0].heading[lang]));
  });

  it.each(["de", "en"] as const)("%s: only the place moves, the block and its link stay the same", (lang) => {
    const early = render(PAGE, lang), late = render(without(PAGE), lang);
    expect(early).not.toBe(late);
    expect(early.match(BLOCK)).toEqual(late.match(BLOCK));
    expect(early.replace(BLOCK, "")).toBe(late.replace(BLOCK, ""));
  });
});
