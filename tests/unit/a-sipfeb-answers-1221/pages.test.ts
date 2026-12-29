import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import AnswerPageView from "@/components/answer-pages/AnswerPageView";
import { ANSWER_PAGES, answerSeoTitle, findVisibleAnswerPage } from "@/lib/answer-pages/registry";
import { fill } from "@/lib/answer-pages/schema";
import { sittingPlaceholders } from "@/lib/answer-pages/sitting-values";
import { renderLlmsTxt } from "@/lib/agent-docs/render-llms";
import { CHANGELOG } from "@/lib/changelog";
import { OFFICIAL_SITTINGS } from "@/lib/exam-dates";
import { HELD_SITTINGS } from "../helpers/unconfirmed-window";

(globalThis as { React?: unknown }).React = React;

vi.mock("next/navigation", () => ({
  usePathname: () => "/blog", useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => new URLSearchParams(),
}));

const FEB = "sip4a-sip5a-februar-2027-termine-anmeldung";
const PARTS = "sip4a-sip5a-welches-fach-welcher-pruefungsteil";
const APPROBATION = "approbation-oesterreich-nostrifizierung-berufsberechtigung";
const SLUGS = [FEB, PARTS, APPROBATION];
const ON = { ANSWER_PAGES_ENABLED: "true" };
const NOW = new Date("2026-12-29T10:00:00Z");
const LANGS = ["de", "en"] as const;

const html = (slug: string, lang: "de" | "en") => {
  vi.stubEnv("ANSWER_PAGES_ENABLED", "true");
  return renderToStaticMarkup(React.createElement(AnswerPageView, { page: findVisibleAnswerPage(slug, ON)!, lang, now: NOW }));
};

afterEach(() => { vi.unstubAllEnvs(); });

describe("a-sipfeb-answers-1221: three answer pages", () => {
  it.each(SLUGS)("%s renders in DE and EN with no open placeholder, dash or exclamation mark in its copy", (slug) => {
    const page = findVisibleAnswerPage(slug, ON)!;
    expect(page).toBeTruthy();
    for (const lang of LANGS) {
      const out = html(slug, lang);
      expect(out).toContain(`data-answer-page="${page.id}"`);
      expect(out.replace(/<script[\s\S]*?<\/script>/g, "")).not.toMatch(/\{\w+\}/);
      // Titles and description come filled from the registry: no fill() here, or a leak into the metadata would pass.
      for (const b of [page.title, page.seo_title!, page.description]) expect(b[lang]).not.toMatch(/[–—!{}]/);
      const jsonLd = [...out.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
      expect(jsonLd).toHaveLength(1);
      expect(jsonLd[0]["@type"]).toBe("FAQPage");
      expect(JSON.stringify(jsonLd)).not.toMatch(/\{\w+\}/);
      const copy = [page.answer, ...page.sections.flatMap((s) => [s.heading, ...s.paragraphs, ...(s.steps ?? [])]), ...page.faq.flatMap((f) => (f.kind === "text" ? [f.q, f.a] : []))];
      for (const b of copy) expect(fill(b[lang])).not.toMatch(/[–—!{}]/);
      expect(`${answerSeoTitle(page, lang, NOW)} | MedPrüf`.length).toBeLessThanOrEqual(70);
      expect(page.description[lang].length).toBeLessThanOrEqual(160);
      expect(out).not.toMatch(/€|\bEUR\b/);
    }
  });

  it("the February page names both dates and the shared window from OFFICIAL_SITTINGS", () => {
    const page = findVisibleAnswerPage(FEB, ON)!;
    expect(page.title.de).toBe("SIP 4a und SIP 5a im Februar 2027: Wann sind die Prüfungen, und wann läuft die Anmeldung?");
    expect(answerSeoTitle(page, "en", NOW)).toBe("SIP 4a, SIP 5a February 2027: dates, registration");
    expect(html(FEB, "de")).toContain("Die SIP 5a findet am 15. Februar 2027 statt, die SIP 4a am 19. Februar 2027. Die Anmeldefrist ist für beide gleich: 4. bis 18. Jänner 2027.");
    expect(html(FEB, "en")).toContain("The SIP 5a takes place on 15 February 2027, the SIP 4a on 19 February 2027. The registration window is the same for both: 4 to 18 January 2027.");
  });

  it("the March window is named with its condition, from OFFICIAL_SITTINGS", () => {
    expect(html(FEB, "de")).toContain("Die Anmeldefrist dafür ist für beide gleich: 25. Jänner 2027 bis 8. Februar 2027.");
    expect(html(FEB, "de")).toContain("wenn Sie dieselbe Prüfung weder im Februar noch im April ablegen");
    expect(html(FEB, "en")).toContain("Its registration window is the same for both: 25 January 2027 to 8 February 2027.");
    expect(html(FEB, "en")).toContain("only if you take the same exam neither in February nor in April");
    for (const lang of LANGS) expect(html(FEB, lang)).not.toMatch(/vorläufig|provisional/);
    // A held window is never named: its placeholder stays open and the open placeholder test fails.
    expect(sittingPlaceholders(HELD_SITTINGS)).not.toHaveProperty("sipMarWindowDe");
  });

  it("the placeholders are empty, so they stay visible, when the two exams stop sharing one window", () => {
    expect(sittingPlaceholders()).toMatchObject({ sipFebWindowDe: "4. bis 18. Jänner 2027", sipFebWindowEn: "4 to 18 January 2027" });
    const moved = OFFICIAL_SITTINGS.map((s) => (s.exam_key === "sip5a" && s.date === "2027-02-15" ? { ...s, registration_closes: "2027-01-19" } : s));
    expect(sittingPlaceholders(moved)).toEqual({});
    expect(sittingPlaceholders([])).toEqual({});
  });

  it("the subject table holds the three SIP 4a blocks and seven SIP 5a tertials of the forms", () => {
    const rows = findVisibleAnswerPage(PARTS, ON)!.sections.find((s) => s.table)!.table!.rows;
    const of = (exam: string) => rows.filter((r) => r.amount.de === exam).map((r) => r.set_by.de).sort();
    expect(of("SIP 4a")).toEqual(["Block 25", "Block 26", "Block 27"]);
    expect(of("SIP 5a")).toEqual(["T1", "T2", "T3", "T4", "T5", "T6", "T7"]);
    expect(rows.map((r) => r.item.de)).toEqual([...rows.map((r) => r.item.de)].sort((a, b) => a.localeCompare(b, "de")));
  });

  // a-feb-table-fix-1222: at 375 px only the first two columns show without a swipe, so the exam comes second.
  it.each(LANGS)("the subject table shows the exam in the second column (%s)", (lang) => {
    const table = /<table[^>]*data-answer-table[^>]*>([\s\S]*?)<\/table>/.exec(html(PARTS, lang))![1];
    const cells = (row: string) => [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((m) => m[1]);
    const [head, ...rows] = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => cells(m[1]));
    expect(head).toEqual(lang === "de" ? ["Fach", "Prüfung", "Prüfungsteil", "Quelle"] : ["Subject", "Exam", "Exam part", "Source"]);
    expect(rows).toHaveLength(10);
    for (const row of rows) {
      expect(row[1]).toMatch(/^SIP [45]a$/);
      expect(row[2]).toMatch(/^(Block 2[567]|T[1-7])$/);
      expect(row[3]).toContain(row[1]);
    }
  });

  it("the free-sample link carries the campaign, on these pages only, equal to the changelog ship date", () => {
    const tagged = ANSWER_PAGES.filter((p) => p.sample_campaign);
    expect(tagged.map((p) => p.slug)).toEqual(SLUGS);
    const entry = CHANGELOG.find((e) => e.title.en === "Three new answer pages for the February SIP sitting")!;
    const campaign = `sipfeb-answers-${entry.date.slice(5).replace("-", "")}`;
    for (const page of tagged) {
      expect(page.sample_campaign).toBe(campaign);
      const link = /<a [^>]*data-answer-sample[^>]*>/.exec(html(page.slug, "de"))![0].replace(/&amp;/g, "&");
      const url = new URL(/href="([^"]+)"/.exec(link)![1], "https://medpruf.com");
      expect(url.pathname).toBe("/login");
      expect(Object.fromEntries(url.searchParams)).toMatchObject({ mode: "register", intent: "free", exam: page.bank, utm_source: "answer_page", utm_medium: "site", utm_campaign: campaign, utm_content: page.slug });
    }
    expect(html("sip4a-sip5a-bloecke-wiederholen-ganze-pruefung", "de")).not.toContain("utm_source=answer_page");
  });

  it("llms.txt lists the pages with filled titles", () => {
    const out = renderLlmsTxt(ON);
    for (const slug of SLUGS) expect(out).toContain(`https://medpruf.com/blog/${slug}`);
    expect(out).toContain("SIP 4a and SIP 5a in February 2027: when are the exams, and when is registration open?");
    expect(out).not.toMatch(/\{\w+\}/);
  });
});
