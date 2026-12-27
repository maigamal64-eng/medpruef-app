import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import AnswerPageView from "@/components/answer-pages/AnswerPageView";
import SipStart from "@/components/exam-calendar/SipStart";
import { ANSWER_PAGES, answerPath } from "@/lib/answer-pages/registry";
import { ANSWER_PLACEHOLDERS } from "@/lib/answer-pages/schema";
import { OFFICIAL_SITTINGS } from "@/lib/exam-dates";
import { formatDisplayDate } from "@/lib/exam-formats";
import { FORMAT_COPY } from "@/lib/i18n-lb-formats";

// a-wed-build2-1230: the findings M1 and M2 of the review of the Wednesday release.
(globalThis as { React?: typeof React }).React = React;
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, redirect: (to: string) => { throw new Error(`NEXT_REDIRECT:${to}`); },
  usePathname: () => "/", useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => new URLSearchParams(),
}));
beforeAll(async () => {
  await Promise.all([import("@/app/pruefungskalender/page"), import("@/app/exam-formats/[exam]/page")]);
}, 60_000);
beforeEach(() => { vi.stubEnv("ANSWER_PAGES_ENABLED", "true"); vi.stubEnv("SITTING_PAGES_ENABLED", "true"); });
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

type Lang = "de" | "en";
const LANGS = ["de", "en"] as const;
const page = (slug: string) => ANSWER_PAGES.find((p) => p.slug === slug)!;

describe("M1: the week plan names the book and links the guide it speaks of", () => {
  const plan = page("rezeptierkunde-gerichtsmedizin-pruefungswoche-lernplan");
  const guide = page("rezeptierkunde-gerichtsmedizin-pflichtpruefungen");

  it.each(LANGS)("%s", (lang) => {
    const html = renderToStaticMarkup(React.createElement(AnswerPageView, { page: plan, lang, now: new Date("2026-12-30T09:00:00Z") }));
    const from = html.indexOf(lang === "de" ? "Die Gerichtsmedizin ist in Wien mündlich" : "Forensic medicine in Vienna is oral");
    expect(from).toBeGreaterThan(-1);
    const paragraph = html.slice(from, html.indexOf("</p>", from));
    expect(guide).toBeDefined();
    expect(paragraph).toContain(`href="${answerPath(guide, lang)}"`);
    expect(paragraph).toContain(String(ANSWER_PLACEHOLDERS.gmTextbook));
    expect(paragraph).not.toMatch(/stehen oben|stated above|genannten Lehrbuch|named textbook|\{gmTextbook\}|\]\(/);
  });
});

describe("M2: an earlier sitting whose window nobody confirmed is named on top", () => {
  const march = OFFICIAL_SITTINGS.filter((s) => s.window_unconfirmed && s.date === "2027-03-10");
  const block = (html: string) => /<section[^>]*data-sip-start[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
  const lines = (html: string) => [...html.matchAll(/<p[^>]*data-window-unknown[\s\S]*?<\/p>/g)].map((m) => m[0]);
  const render = (iso: string, lang: Lang, exam?: "sip4a" | "sip5a", date?: string) =>
    renderToStaticMarkup(React.createElement(SipStart, { lang, now: new Date(iso), exam, date }));

  describe.each(LANGS)("%s", (lang) => {
    // 18 January runs until midnight in Vienna, 23:00 UTC.
    it.each(["2027-01-03T10:00:00Z", "2027-01-04T10:00:00Z", "2027-01-18T10:00:00Z", "2027-01-18T22:59:00Z"])("%s: the February window stands alone", (iso) => {
      const html = render(iso, lang);
      expect(html).toContain('dateTime="2027-01-18"');
      expect(html).toContain('dateTime="2027-02-15"');
      expect(lines(html)).toEqual([]);
      expect(html).not.toContain(formatDisplayDate("2027-03-10", lang));
    });

    it.each(["2027-01-18T23:01:00Z", "2027-01-19T10:00:00Z", "2027-02-09T10:00:00Z", "2027-03-10T10:00:00Z"])("%s: the April window and one line for March", (iso) => {
      const html = render(iso, lang);
      expect(html).toContain('dateTime="2027-03-15"');
      expect(html).toContain('dateTime="2027-04-27"');
      const [line, ...more] = lines(html);
      expect(more).toEqual([]);
      for (const s of march) expect(line).toContain(s.learner_label[lang]);
      expect(line).toContain(formatDisplayDate("2027-03-10", lang));
      expect(line).toContain(FORMAT_COPY[lang].windowUnknown);
      expect(line).toContain(`href="${march[0].source_url}"`);
      // The dates of the unconfirmed window itself are never shown.
      for (const s of march) for (const d of [s.registration_opens!, s.registration_closes!]) {
        expect(html).not.toContain(d);
        expect(html).not.toContain(formatDisplayDate(d, lang));
      }
      expect(html).not.toMatch(/€|EUR|[–—]/);
    });

    it("a page about one exam names that exam only", () => {
      const [line] = lines(render("2027-01-19T10:00:00Z", lang, "sip4a"));
      expect(line).toContain("SIP4a");
      expect(line).not.toContain("SIP5a");
    });

    it("the line goes once the sitting is over, and a page about one sitting stays with it", () => {
      expect(lines(render("2027-03-11T10:00:00Z", lang))).toEqual([]);
      expect(lines(render("2027-01-19T10:00:00Z", lang, "sip4a", "2027-04-27"))).toEqual([]);
    });
  });

  it("the calendar and both format pages show it on 19 January", async () => {
    vi.useFakeTimers({ now: new Date("2027-01-19T10:00:00Z"), toFake: ["Date"] });
    const calendar = renderToStaticMarkup(await (await import("@/app/pruefungskalender/page")).default({ searchParams: Promise.resolve({ lang: "de" }) }));
    expect(lines(block(calendar))).toHaveLength(1);
    for (const exam of ["sip4a", "sip5a"]) {
      const html = renderToStaticMarkup(await (await import("@/app/exam-formats/[exam]/page")).default({ params: Promise.resolve({ exam }), searchParams: Promise.resolve({ lang: "de" }) }));
      expect(lines(block(html)), exam).toHaveLength(1);
    }
  });
});
