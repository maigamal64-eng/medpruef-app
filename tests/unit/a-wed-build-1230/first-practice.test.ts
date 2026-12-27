import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinishedRun } from "@/app/selbsttest/_parts/SelftestResult";
import { ANSWER_PAGES } from "@/lib/answer-pages/registry";
import { selftestCopy } from "@/lib/public-selftest/copy";

(globalThis as { React?: unknown }).React = React;
vi.mock("next/navigation", () => ({
  usePathname: () => "/blog", useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => new URLSearchParams(),
}));
beforeEach(() => { vi.stubEnv("ANSWER_PAGES_ENABLED", "true"); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("Vienna article: practice right under the short answer", () => {
  const page = ANSWER_PAGES.find((p) => p.slug === "nostrifizierung-medizin-wien-ablauf-schritte")!;
  it.each(["de", "en"] as const)("%s: one practice link, before the first step", async (lang) => {
    const { default: AnswerPageView } = await import("@/components/answer-pages/AnswerPageView");
    const html = renderToStaticMarkup(React.createElement(AnswerPageView, { page, lang, now: new Date("2026-12-30T09:00:00Z") }));
    expect(html.match(/data-answer-sample-block/g)).toHaveLength(1);
    const at = html.indexOf("data-answer-sample-block");
    expect(at).toBeGreaterThan(html.indexOf('id="answer-short"'));
    expect(at).toBeLessThan(html.indexOf(page.sections[0].heading[lang]));
  });
});

describe("self-test: a button beside the score leads to saving", () => {
  const run: FinishedRun = {
    bank: "kmp_innsbruck", selections: { 1: [0] }, spentMs: {}, timedOut: false,
    items: [{ id: 1, field: "Neurologie", question: "Frage?", options: [{ text: "A", correct: true }, { text: "B", correct: false }], required: 1, keyFingerprint: "k1:x" }],
    score: { correct: 1, total: 1, fields: [{ field: "Neurologie", correct: 1, total: 1 }], items: [{ id: 1, field: "Neurologie", isCorrect: true, answered: true }] },
  } as unknown as FinishedRun;
  it.each(["de", "en"] as const)("%s", async (lang) => {
    const { default: SelftestResult } = await import("@/app/selbsttest/_parts/SelftestResult");
    const html = renderToStaticMarkup(React.createElement(SelftestResult, { lang, run, source: "direct", onRestart() {} }));
    const jump = /<a[^>]*data-testid="selftest-save-jump"[^>]*>([\s\S]*?)<\/a>/.exec(html);
    expect(jump?.[1]).toContain(selftestCopy("save_title", lang));
    const target = /href="#([^"]+)"/.exec(jump?.[0] ?? "")?.[1];
    expect(target).toBeTruthy();
    expect(html).toMatch(new RegExp(`<h3 id="${target}" tabindex="-1"`));
    // Beside the score: after the value, before the result by subject area.
    const at = html.indexOf("selftest-save-jump");
    expect(at).toBeGreaterThan(html.indexOf("mp-result-card__value"));
    expect(at).toBeLessThan(html.indexOf("selftest-fields"));
    // The review and the free use stay.
    for (const id of ["selftest-review-toggle", "selftest-sitting", "selftest-save-cta", "selftest-restart"]) expect(html).toContain(`data-testid="${id}"`);
  });
});
