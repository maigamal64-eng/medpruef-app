import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DE_KP_ANSWER_DATA, DE_KP_ANSWER_PAGES, deKpAnswerPath, deKpLinkWithUtm, findDeKpAnswerPage } from "@/lib/de-kp/answers/registry";
import { DE_KP_ANSWER_SITEMAP } from "@/lib/de-kp/answers/slugs";
import { DE_KP_ANSWER_UI, DE_KP_ANSWERS_BLOCK } from "@/lib/de-kp/answers/copy";
import { deKpArticleSchema, deKpFaqEntries, deKpFaqSchema, jsonLdText } from "@/lib/de-kp/answers/schema";
import type { Bilingual, DeKpAnswerPage } from "@/lib/de-kp/answers/types";

const ROOT = path.resolve(__dirname, "../../..");
const read = (r: string) => readFileSync(path.join(ROOT, r), "utf8");

/** Every learner-visible string of a page, in both languages, with its path. */
function strings(page: DeKpAnswerPage): { path: string; lang: "de" | "en"; text: string }[] {
  const out: { path: string; lang: "de" | "en"; text: string }[] = [];
  const add = (p: string, b: Bilingual) => { out.push({ path: p, lang: "de", text: b.de }, { path: p, lang: "en", text: b.en }); };
  add("title", page.title); if (page.seo_title) add("seo_title", page.seo_title); add("description", page.description); add("answer", page.answer);
  page.sections.forEach((s, i) => {
    add(`sections[${i}].heading`, s.heading);
    s.paragraphs.forEach((p, j) => add(`sections[${i}].p[${j}]`, p));
    s.steps?.forEach((p, j) => add(`sections[${i}].steps[${j}]`, p));
    s.links?.forEach((l, j) => add(`sections[${i}].links[${j}]`, l.label));
  });
  page.faq.forEach((f, i) => { add(`faq[${i}].q`, f.q); add(`faq[${i}].a`, f.a); });
  return out;
}

const DATE_LIKE = /\b(19|20)\d{2}\b|\b\d{1,2}\.\s?\d{1,2}\.|\b\d{1,2}\/\d{1,2}\b/;
const MONTHS = /\b(Jänner|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|January|February|March|May|June|July|October|December)\b/;
const PRICE = /€|\bEUR\b|\bEuro\b|\bUSD\b|\d+[,.]\d{2}\b|\bPreis|\bprice|\bgratis\b/i;
const INFORMAL_DE = /\b(du|dich|dir|dein|deine|deinen|deinem|deiner|euch|euer)\b/;
const INTERNAL = /\bLektor\b|\bVisite\b|\bSoT\b|\blane [AB]\b|\bKassa\b|\bpick-|\bMUX-|\bdecisions\.json\b/i;
const PROMISE = /garantiert|garantie|guarantee|Bestehensquote|pass rate|Erfolgsquote|success rate|bestehen Sie sicher|sure to pass|so bestehen Sie|how to pass/i;
const NEVER_SAY = [/\bofficial\b/i, /\boffiziell/i, /\breal\b/i, /\brecalled\b/i, /altfrag/i, /altfall/i, /matches the exam/i, /exactly like the exam/i, /unlimited/i, /\bgratis\b/i, /\bechte[rsnm]?\b/i, /\bAI\b|\bKI\b|künstliche Intelligenz|\bbot\b/i];
const AUSTRIA = /Wien|Vienna|Österreich|Austria|Innsbruck|\bSIP\b|Stichprobentest|\bKMP\b|MedUni|ÖÄK|Nostrifi|Rezeptierkunde|de-AT/i;

describe("Germany answer data (a-dekp-answers-1214)", () => {
  it("every slug is unique and the sitemap literals equal the data files", () => {
    expect(new Set(DE_KP_ANSWER_PAGES.map((p) => p.slug)).size).toBe(DE_KP_ANSWER_PAGES.length);
    for (const p of DE_KP_ANSWER_PAGES) expect(p.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)+$/);
    expect(DE_KP_ANSWER_SITEMAP).toEqual(DE_KP_ANSWER_PAGES.map((p) => ({ path: `/kenntnispruefung-deutschland/antworten/${p.slug}`, checked_on: p.checked_on })));
  });

  it("no Germany page is in the Austrian registry and no Austrian data file names the Germany route", () => {
    for (const file of ["src/lib/answer-pages/pages.data.json", "src/lib/answer-pages/pages.articles.json"]) {
      const text = read(file);
      for (const p of DE_KP_ANSWER_PAGES) expect(text, `${file} ${p.slug}`).not.toContain(p.slug);
      expect(text).not.toContain("kenntnispruefung-deutschland");
    }
  });

  it.each(DE_KP_ANSWER_PAGES.map((p) => [p.id, p] as const))("%s: shape, links and claims", (_id, page) => {
    expect(page.title.de.endsWith("?")).toBe(true);
    expect(page.title.en.endsWith("?")).toBe(true);
    for (const l of ["de", "en"] as const) {
      expect(page.description[l].length).toBeLessThanOrEqual(160);
      if (page.seo_title) expect(page.seo_title[l].length, page.id).toBeLessThanOrEqual(60);
    }
    expect(page.faq.length).toBeGreaterThanOrEqual(3);
    expect(page.checked_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    if (page.article) expect(page.article.published_on).toMatch(/^(\d{4}-\d{2}-\d{2}|PLACEHOLDER)$/);
    for (const slug of page.related) { expect(findDeKpAnswerPage(slug), slug).not.toBeNull(); expect(slug).not.toBe(page.slug); }
    const ids = new Set(page.claims.map((c) => c.id));
    expect(ids.size).toBe(page.claims.length);
    for (const c of page.claims) {
      if (c.source_id === "product") expect(c.status).toBe("product");
      else { expect(DE_KP_ANSWER_DATA.sources[c.source_id], `${c.id} -> ${c.source_id}`).toBeDefined(); expect(c.status).toBe("official"); }
      expect(c.quote.length).toBeGreaterThan(0);
    }
    const used = [...page.answer_claims, ...page.sections.flatMap((s) => s.claims), ...page.faq.flatMap((f) => f.claims)];
    for (const id of used) expect(ids.has(id), id).toBe(true);
    for (const s of page.sections) expect(s.claims.length, s.heading.de).toBeGreaterThan(0);
    expect(page.answer_claims.length).toBeGreaterThan(0);
    for (const s of page.sections) for (const l of s.links ?? []) {
      if (l.href.startsWith("/")) expect(l.href, l.href).toMatch(/^\/kenntnispruefung-deutschland(\/|$)/);
      else expect(l.href).toMatch(/^https:\/\//);
    }
  });

  it.each(DE_KP_ANSWER_PAGES.map((p) => [p.id, p] as const))("%s: copy rules and boundary", (_id, page) => {
    for (const { path: p, lang, text } of strings(page)) {
      const where = `${page.id} ${p}.${lang}: ${text}`;
      expect(text.trim().length, where).toBeGreaterThan(0);
      expect(text, where).not.toMatch(/[–—]/);
      expect(text, where).not.toMatch(MONTHS);
      expect(text, where).not.toMatch(DATE_LIKE);
      expect(text, where).not.toMatch(PRICE);
      expect(text, where).not.toMatch(INTERNAL);
      expect(text, where).not.toMatch(PROMISE);
      expect(text, where).not.toMatch(AUSTRIA);
      expect(text, where).not.toMatch(/!/);
      expect(text, where).not.toMatch(/\{\w+\}/);
      for (const re of NEVER_SAY) expect(text, where).not.toMatch(re);
      if (lang === "de") expect(text, where).not.toMatch(INFORMAL_DE);
    }
    for (const c of page.claims) expect(c.quote, c.id).not.toMatch(/[–—]/);
  });

  it("sources carry a url, edition, read date and hash and no Austrian host", () => {
    for (const [id, s] of Object.entries(DE_KP_ANSWER_DATA.sources)) {
      expect(s.url, id).toMatch(/^https:\/\//);
      expect(s.url, id).not.toMatch(AUSTRIA);
      expect(s.read_on, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(s.edition.length, id).toBeGreaterThan(0);
      expect(s.sha256, id).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("code-owned strings follow the same rules", () => {
    for (const lang of ["de", "en"] as const) {
      const all = [...Object.values(DE_KP_ANSWER_UI[lang]), ...Object.values(DE_KP_ANSWERS_BLOCK[lang])];
      for (const text of all) {
        expect(text).not.toMatch(/[–—]/);
        expect(text).not.toMatch(PROMISE);
        expect(text).not.toMatch(AUSTRIA);
        expect(text).not.toMatch(PRICE);
        for (const re of NEVER_SAY) expect(text).not.toMatch(re);
        if (lang === "de") expect(text).not.toMatch(INFORMAL_DE);
      }
    }
  });
});

describe("Germany answer paths, links and JSON-LD", () => {
  it("paths are one URL per page, English through ?lang=en, tracking campaign dekp-answers", () => {
    const page = { slug: "x-y" };
    expect(deKpAnswerPath(page)).toBe("/kenntnispruefung-deutschland/antworten/x-y");
    expect(deKpAnswerPath(page, "en")).toBe("/kenntnispruefung-deutschland/antworten/x-y?lang=en");
    expect(deKpAnswerPath(page, "de", "de_kp_answers")).toBe("/kenntnispruefung-deutschland/antworten/x-y?utm_source=de_kp_answers&utm_medium=site&utm_campaign=dekp-answers");
    expect(deKpLinkWithUtm("/kenntnispruefung-deutschland/faelle", "en", "de_kp_answers")).toBe("/kenntnispruefung-deutschland/faelle?lang=en&utm_source=de_kp_answers&utm_medium=site&utm_campaign=dekp-answers");
  });

  it("FAQPage and Article markup agree with the visible text, a placeholder date is left out, no de-AT", () => {
    const page: DeKpAnswerPage = {
      id: "t", slug: "t-t", title: { de: "T?", en: "T?" }, description: { de: "d", en: "d" }, answer: { de: "a", en: "a" }, answer_claims: ["c"],
      sections: [], faq: [{ q: { de: "Frage?", en: "Question?" }, a: { de: "Antwort", en: "Answer" }, claims: ["c"] }], related: [],
      claims: [{ id: "c", source_id: "product", status: "product", quote: "q" }], checked_on: "2026-12-14", article: { published_on: "PLACEHOLDER" },
    };
    const url = "https://medpruf.com/kenntnispruefung-deutschland/antworten/t-t";
    const entries = deKpFaqEntries(page, "en");
    expect(entries).toEqual([{ q: "Question?", a: "Answer" }]);
    const faq = deKpFaqSchema(page, "en", url, entries);
    expect(faq.inLanguage).toBe("en");
    expect(faq.mainEntity[0].name).toBe("Question?");
    const art = deKpArticleSchema(page, "de", url);
    expect(art).not.toBeNull();
    expect(art).not.toHaveProperty("datePublished");
    expect(deKpArticleSchema({ ...page, article: { published_on: "2026-12-16" } }, "de", url)).toHaveProperty("datePublished", "2026-12-16");
    expect(deKpArticleSchema({ ...page, article: undefined }, "de", url)).toBeNull();
    expect(jsonLdText({ a: "</script>" })).not.toContain("</script>");
    expect(JSON.stringify([faq, art])).not.toContain("de-AT");
  });
});

describe("Germany answer surface files stay on the Germany side", () => {
  const FILES = [
    "src/components/de-kp/DeKpAnswerView.tsx", "src/app/kenntnispruefung-deutschland/antworten/[slug]/page.tsx",
    "src/lib/de-kp/answers/registry.ts", "src/lib/de-kp/answers/schema.ts", "src/lib/de-kp/answers/copy.ts", "src/lib/de-kp/answers/slugs.ts", "src/lib/de-kp/answers/types.ts", "src/lib/de-kp/answers/date.ts",
  ];
  it("imports no Austrian answer-page module except the shared shell, no sample, no self-test, no sitting, no Austrian link", () => {
    for (const f of FILES) {
      const text = read(f);
      const imports = [...text.matchAll(/from\s+["'](@\/[^"']+)["']/g)].map((m) => m[1]);
      for (const i of imports) {
        if (i.startsWith("@/lib/answer-pages") || i.startsWith("@/components/answer-pages")) expect([f, i], f).toEqual(["src/components/de-kp/DeKpAnswerView.tsx", "@/components/answer-pages/AnswerShell"]);
        expect(i, f).not.toMatch(/exam-dates|selftest|reminder-lines|public-selftest|study-plan-public|seo\/kenntnispruefung-oesterreich/);
      }
      expect(text, f).not.toMatch(/AnswerSampleLink|SelftestEntryLink|answerLead|"\/blog|`\/blog|kenntnispruefung-oesterreich|kenntnispruefung-wien|wien-route|de-AT/);
      expect(text, f).not.toMatch(/[–—]/);
    }
  });

  it("dates print with the German locale (no Austrian Jänner)", async () => {
    const { formatAnswerDate } = await import("@/lib/de-kp/answers/date");
    expect(formatAnswerDate("2027-01-15", "de")).toBe("15. Januar 2027");
    expect(formatAnswerDate("2026-12-14", "en")).toBe("14 December 2026");
    expect(read("src/components/de-kp/DeKpAnswerView.tsx")).not.toContain("guidance/facts");
  });

  it("the route is flag-gated and in the Germany path; the sitemap block has no hreflang", () => {
    const route = read("src/app/kenntnispruefung-deutschland/antworten/[slug]/page.tsx");
    expect(route).toContain("if (!deKpEnabled()) notFound();");
    const sitemap = read("src/app/sitemap.ts");
    expect(sitemap).toContain("DE_KP_ANSWER_SITEMAP");
    expect(sitemap).toMatch(/deKpEnabled\(\) \? DE_KP_ANSWER_SITEMAP/);
    expect(sitemap.split("DE_KP_ANSWER_SITEMAP.map")[1].split("\n")[0]).not.toMatch(/alternates|languages|de-AT/);
  });
});
