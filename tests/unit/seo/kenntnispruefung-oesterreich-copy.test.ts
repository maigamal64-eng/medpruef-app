import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OFFICIAL_SITTINGS } from "@/lib/exam-dates";
import { ANSWER_PAGES } from "@/lib/answer-pages/registry";
import {
  HUB_COPY,
  HUB_GUIDE_SLUGS,
  HUB_READ_ON,
  HUB_SOURCES,
  HUB_URL,
  hubArabicEnabled,
  type HubLang,
} from "@/lib/seo/kenntnispruefung-oesterreich-copy";
import { buildFaqSchema } from "@/lib/seo/kenntnispruefung-oesterreich-schema";

(globalThis as { React?: unknown }).React = React;

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  usePathname: () => "/kenntnispruefung-oesterreich", useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => { vi.unstubAllEnvs(); });

const LANGS: HubLang[] = ["de", "en", "ar"];
// Where "Deutschland" may name the German procedure: the direct answer, the contrast box and the first FAQ answer.
const copyOutsideContrast = () => {
  const { contrastRows, contrastHead, contrastHeading, contrastLink, contrastSource, answer, faq, ...rest } = HUB_COPY; // eslint-disable-line @typescript-eslint/no-unused-vars
  return { rest, faqRest: faq.slice(1) };
};

describe("hub copy", () => {
  it("has no em or en dash and no price except the official fee, in every language", () => {
    const text = JSON.stringify(HUB_COPY);
    expect(text).not.toMatch(/[–—]/);
    expect(text).not.toMatch(/€|\bEUR\s*(?!150\b)\d/i);
    expect(text).not.toMatch(/\b(\d+[.,]?\d*)\s*(euro|eur)\b(?<!150 euro)/i);
    expect(text).not.toMatch(/gratis|kostenlos(?!e Probe)|rabatt|discount|refund|erstattung/i);
  });

  it("never says AI or bot and never calls the Austrian exam German", () => {
    const { rest, faqRest } = copyOutsideContrast();
    const text = JSON.stringify([rest, faqRest]);
    expect(text).not.toMatch(/\b(AI|KI|bots?)\b/);
    expect(text).not.toMatch(/Deutschland|German exam|Germany|DACH|Approbation|ألمانيا/);
  });

  it("makes no medical claim and calls its bank content curated, never official", () => {
    expect(HUB_COPY.fit.de).toMatch(/kuratierten Übungsfragen/);
    expect(HUB_COPY.fit.de).toMatch(/keine offiziellen oder erinnerten/);
    expect(JSON.stringify(HUB_COPY)).not.toMatch(/bestehen Sie|garantier|guarantee|heilt|diagnos/i);
  });

  it("title and H1 lead with Österreich and Nostrifizierung, never Wien or SIP", () => {
    expect(HUB_COPY.meta.title).toMatch(/Österreich/);
    expect(HUB_COPY.meta.title).toMatch(/Nostrifizierung/);
    expect(HUB_COPY.h1.de).toMatch(/Österreich/);
    expect(HUB_COPY.h1.de).toMatch(/Nostrifizierung/);
    expect(`${HUB_COPY.meta.title} ${HUB_COPY.h1.de}`).not.toMatch(/Wien|SIP/);
  });

  it("types no sitting date: every date comes from OFFICIAL_SITTINGS", () => {
    const text = JSON.stringify(HUB_COPY);
    const months = /(Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|January|February|March|June|July|October|December)/;
    for (const s of OFFICIAL_SITTINGS) {
      expect(text, s.date).not.toContain(s.date);
      if (s.registration_closes) expect(text, s.registration_closes).not.toContain(s.registration_closes);
    }
    // Only the edition of the Merkblatt ("1. 9. 2026" / "1 Sep 2026") may carry a day and a year.
    const stripped = text.replace(/\(1\. 9\. 2026\)|\(1 Sep 2026\)|\(1 سبتمبر 2026\)/g, "");
    expect(stripped).not.toMatch(/\b\d{1,2}\.? ?\d{0,2}\.? ?(2026|2027)\b/);
    expect(stripped).not.toMatch(new RegExp(`\\b\\d{1,2}\\.? ${months.source}`));
  });

  it("every fact, step, branch and FAQ answer names a source that has a URL", () => {
    const keys = new Set(Object.keys(HUB_SOURCES));
    const sources = [
      ...HUB_COPY.branches.map((b) => b.source), ...HUB_COPY.steps.map((s) => s.source), ...HUB_COPY.stpFacts.map((f) => f.source),
      ...HUB_COPY.faq.map((f) => f.source), HUB_COPY.always.source, HUB_COPY.contrastSource,
    ];
    for (const s of sources) expect(keys.has(s.key)).toBe(true);
    for (const url of Object.values(HUB_SOURCES)) expect(url).toMatch(/^https:\/\//);
    expect(HUB_READ_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("has the eight steps, the eight FAQ questions and a full answer in every language", () => {
    expect(HUB_COPY.steps).toHaveLength(8);
    expect(HUB_COPY.faq).toHaveLength(8);
    for (const l of LANGS) {
      for (const f of HUB_COPY.faq) { expect(f.q[l].length).toBeGreaterThan(10); expect(f.a[l].length).toBeGreaterThan(30); }
      expect(HUB_COPY.answer[l].length).toBeGreaterThan(100);
    }
  });

  it("Arabic stays off until its own flag is the literal true", () => {
    expect(hubArabicEnabled({})).toBe(false);
    expect(hubArabicEnabled({ KP_OESTERREICH_AR_ENABLED: "1" })).toBe(false);
    expect(hubArabicEnabled({ KP_OESTERREICH_AR_ENABLED: "true" })).toBe(true);
  });
});

describe("hub page source", () => {
  it("renders the German body, the FAQPage JSON-LD and the canonical without JS", async () => {
    vi.stubEnv("ANSWER_PAGES_ENABLED", "true");
    const layout = await import("@/app/kenntnispruefung-oesterreich/layout");
    const page = await import("@/app/kenntnispruefung-oesterreich/page");
    expect(layout.metadata.alternates?.canonical).toBe("https://medpruf.com/kenntnispruefung-oesterreich");
    expect(HUB_URL).toBe("https://medpruf.com/kenntnispruefung-oesterreich");
    expect(String(layout.metadata.title)).toMatch(/Österreich/);
    const html = renderToStaticMarkup(layout.default({ children: page.default() }));
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain(HUB_COPY.h1.de);
    expect(html).toContain(HUB_COPY.faq[0].a.de);
    // The EN panel is in the HTML for crawlers too; AR is not while its flag is off.
    expect(html).toContain(HUB_COPY.faq[0].a.en);
    expect(html).not.toContain(HUB_COPY.faq[0].a.ar);
    expect(html).not.toContain('"inLanguage":"ar"');
    // Exactly one FAQPage block, German only: EN and AR answers stay in the HTML but not in the schema.
    expect(html.match(/"@type":"FAQPage"/g)).toHaveLength(1);
    expect(html.match(/application\/ld\+json/g)).toHaveLength(1);
    expect(html).toContain('"inLanguage":"de"');
    expect(html).not.toContain('"inLanguage":"en"');
  });

  it("renders the Arabic panel once the flag is on (still one German FAQPage)", async () => {
    vi.stubEnv("KP_OESTERREICH_AR_ENABLED", "true");
    const layout = await import("@/app/kenntnispruefung-oesterreich/layout");
    const page = await import("@/app/kenntnispruefung-oesterreich/page");
    const html = renderToStaticMarkup(layout.default({ children: page.default() }));
    expect(html).toContain(HUB_COPY.faq[0].a.ar);
    expect(html).not.toContain('"inLanguage":"ar"');
    expect(html.match(/"@type":"FAQPage"/g)).toHaveLength(1);
    expect(html).toContain('dir="rtl"');
  });

  it("FAQ schema builder carries all eight questions in each language and no price (the page emits DE only)", () => {
    for (const l of LANGS) {
      const s = buildFaqSchema(l);
      expect(s.mainEntity).toHaveLength(8);
      expect(JSON.stringify(s)).not.toMatch(/€|\bEUR\s*\d{2,}(?<!150)/);
    }
  });

  it("shows only OFFICIAL_SITTINGS dates, each with publisher and read date, and falls back to the calendar", async () => {
    const { default: Body } = await import("@/components/seo/KenntnispruefungOesterreichBody");
    const html = renderToStaticMarkup(React.createElement(Body, { lang: "de", now: new Date("2026-12-08T08:00:00Z") }));
    expect(html).toContain('data-hub-sitting="2027-02-03"');
    expect(html).toContain("Einreichungsfrist 14. Dezember 2026");
    expect(html).toContain("Anmeldefrist 7. Jänner 2027");
    expect(html).toContain("Maßgeblich sind die Angaben der Universität");
    const none = renderToStaticMarkup(React.createElement(Body, { lang: "de", now: new Date("2030-01-01T08:00:00Z") }));
    expect(none).toContain("Termine: siehe Prüfungskalender");
    expect(none).not.toContain("data-hub-sitting=");
  });
});

describe("links and sitemap", () => {
  it("the hub links to the Wien page, the stichprobentest page, the calendar and the five guides", async () => {
    vi.stubEnv("ANSWER_PAGES_ENABLED", "true");
    const { default: Body } = await import("@/components/seo/KenntnispruefungOesterreichBody");
    const html = renderToStaticMarkup(React.createElement(Body, { lang: "de", now: new Date("2026-12-08T08:00:00Z") }));
    expect(html).toContain('href="/kenntnispruefung-wien"');
    expect(html).toContain("SIP4a und SIP5a an der MedUni Wien üben");
    expect(html).toContain('href="/stichprobentest"');
    expect(html).toContain('href="/pruefungskalender"');
    for (const slug of HUB_GUIDE_SLUGS) expect(html, slug).toContain(`href="/blog/${slug}"`);
    expect(html).toContain('href="/pricing"');
    expect(html).not.toContain("kenntnispruefung-deutschland");
    for (const href of html.match(/href="\/[^"]*"/g) ?? []) {
      const p = href.slice(6, -1).split("?")[0];
      expect(["/kenntnispruefung-wien", "/stichprobentest", "/pruefungskalender", "/pricing"].includes(p) || p.startsWith("/blog/"), p).toBe(true);
    }
  });

  it("every linked guide exists in the registry", () => {
    const slugs = new Set(ANSWER_PAGES.map((p) => p.slug));
    for (const slug of HUB_GUIDE_SLUGS) expect(slugs.has(slug), slug).toBe(true);
  });

  it("the sitemap lists the hub", async () => {
    const sitemap = (await import("@/app/sitemap")).default;
    expect(sitemap().some((e) => e.url === HUB_URL)).toBe(true);
  });

  it("the Wien page links back to the hub and keeps its own canonical and title", async () => {
    const layout = await import("@/app/kenntnispruefung-wien/layout");
    expect(layout.metadata.alternates?.canonical).toBe("https://medpruf.com/kenntnispruefung-wien");
    expect(String(layout.metadata.title)).toMatch(/Kenntnisprüfung Wien/);
    const html = renderToStaticMarkup(layout.default({ children: null }));
    expect(html).toContain('href="/kenntnispruefung-oesterreich"');
    expect(html.match(/href="\/kenntnispruefung-oesterreich"/g)).toHaveLength(1);
  });

  it("each of the five guides carries the Überblick link back to the hub", async () => {
    vi.stubEnv("ANSWER_PAGES_ENABLED", "true");
    const { default: View } = await import("@/components/answer-pages/AnswerPageView");
    for (const slug of HUB_GUIDE_SLUGS) {
      const page = ANSWER_PAGES.find((p) => p.slug === slug)!;
      for (const lang of ["de", "en"] as const) {
        const html = renderToStaticMarkup(React.createElement(View, { page, lang, now: new Date("2026-12-08T08:00:00Z") }));
        expect(html, `${slug} ${lang}`).toContain('href="/kenntnispruefung-oesterreich"');
      }
    }
  });
});
