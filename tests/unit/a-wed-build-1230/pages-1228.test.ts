import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AnswerPageView from "@/components/answer-pages/AnswerPageView";
import { ANSWER_DATA, ANSWER_PAGES, answerPath, answerSeoTitle } from "@/lib/answer-pages/registry";
import { faqPageSchema } from "@/lib/answer-pages/schema";
import type { AnswerPage } from "@/lib/answer-pages/types";

(globalThis as { React?: unknown }).React = React;
vi.mock("next/navigation", () => ({
  usePathname: () => "/blog", useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => new URLSearchParams(),
}));
beforeEach(() => { vi.stubEnv("ANSWER_PAGES_ENABLED", "true"); });
afterEach(() => { vi.unstubAllEnvs(); });

const NOW = new Date("2026-12-30T09:00:00Z");
const page = (slug: string) => ANSWER_PAGES.find((p) => p.slug === slug)!;
const render = (p: AnswerPage, lang: "de" | "en") => renderToStaticMarkup(React.createElement(AnswerPageView, { page: p, lang, now: NOW }));
const LICENCE = page("aerzteliste-berufsberechtigung-nach-nostrifizierung");
const VIENNA = page("nostrifizierung-medizin-wien-ablauf-schritte");
const GUIDE = "https://www.aerztekammer.at/documents/261766/417644/Infosheet%20-%20Information%20on%20taking%20up%20medical%20activities%20in%20Austria.pdf/33093069-3f68-fb11-eb09-3235222d3816";
const APPLY = "https://www.meduniwien.ac.at/web/studium-weiterbildung/nostrifizierung/antragstellung/";

describe("licence article: which exams can come up", () => {
  it("names the question in title and heading, within 60 characters with the suffix", () => {
    expect(answerSeoTitle(LICENCE, "en", NOW)).toBe("Austria medical licence: which exams may apply?");
    expect(`${answerSeoTitle(LICENCE, "en", NOW)} | MedPrüf`.length).toBeLessThanOrEqual(60);
    expect(LICENCE.title).toEqual({ en: "Which exams may you need to practise medicine in Austria?", de: "Welche Prüfungen können Sie brauchen, um in Österreich als Ärztin oder Arzt zu arbeiten?" });
    expect(faqPageSchema(LICENCE, "en", "https://medpruf.com/x", []).name).toBe(LICENCE.title.en);
  });

  it.each(["de", "en"] as const)("%s: two lines and the exam overview stand before the date box", (lang) => {
    const html = render(LICENCE, lang);
    const lead = html.indexOf("data-answer-lead");
    const intro = html.indexOf("data-answer-intro");
    const heading = html.indexOf(lang === "en" ? "Which exams can come up" : "Welche Prüfungen vorkommen können");
    expect(intro).toBeGreaterThan(-1);
    expect(heading).toBeGreaterThan(intro);
    expect(lead).toBeGreaterThan(heading);
    const above = html.slice(intro, lead);
    expect(above).toContain(`href="${GUIDE}"`);
    expect(above).toContain(`href="${answerPath(VIENNA, lang)}"`);
    expect(above).toContain(`href="${answerPath(page("rezeptierkunde-gerichtsmedizin-pflichtpruefungen"), lang)}"`);
    expect(above).not.toMatch(/\]\(|\b20\d{2}\b(?!Infos)/);
  });

  it("every new statement has a claim with a source", () => {
    const ids = new Map(LICENCE.claims.map((c) => [c.id, c]));
    expect(LICENCE.intro!.claims.length).toBeGreaterThan(5);
    for (const id of LICENCE.intro!.claims) expect(ANSWER_DATA.sources[ids.get(id)!.source_id], id).toBeDefined();
    const guide = Object.entries(ANSWER_DATA.sources).find(([, s]) => s.url === GUIDE);
    expect(guide?.[1].read_on).toBe("2026-12-27");
  });

  it("no other page has an intro, so no other page changes", () => {
    expect(ANSWER_PAGES.filter((p) => p.intro).map((p) => p.slug)).toEqual([LICENCE.slug]);
  });
});

describe("Vienna steps article", () => {
  it.each(["de", "en"] as const)("%s: the list is called preparation and links the university's application page", (lang) => {
    const html = render(VIENNA, lang);
    expect(html).toContain(lang === "de" ? "Diese Liste dient der Vorbereitung, sie ist nicht der Antrag." : "Use this list to prepare; it is not the application.");
    expect(html).toMatch(new RegExp(`<a href="${APPLY}"[^>]*target="_blank"[^>]*>`));
    expect(html).not.toMatch(/\]\(https/);
  });
});
