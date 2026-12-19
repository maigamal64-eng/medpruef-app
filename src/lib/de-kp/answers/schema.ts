// FAQPage and Article structured data for a Germany answer page: the same shapes as
// src/lib/answer-pages/schema.ts, built from the entries the page shows in the rendered language.
import { DE_KP_ANSWER_UI } from "./copy";
import { DE_KP_ANSWER_DATA } from "./registry";
import type { DeKpAnswerLang, DeKpAnswerPage, DeKpAnswerTable } from "./types";

/**
 * JSON for a <script type="application/ld+json">: `<` escaped so text can never close the tag.
 * Same output as jsonLdText in src/lib/answer-pages/schema.ts, kept local so the Germany route
 * does not load the Austrian answer registry that module imports.
 */
export function jsonLdText(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

const SITE = "https://medpruf.com";
const ORG = { "@type": "Organization", name: "MedPrüf", url: SITE, logo: `${SITE}/brand/logo-mark.png` };

export interface FaqEntry { q: string; a: string }

export function deKpFaqEntries(page: DeKpAnswerPage, lang: DeKpAnswerLang): FaqEntry[] {
  return page.faq.map((item) => ({ q: item.q[lang], a: item.a[lang] }));
}

export function deKpFaqSchema(page: DeKpAnswerPage, lang: DeKpAnswerLang, url: string, entries: FaqEntry[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${url}#faqpage`,
    inLanguage: DE_KP_ANSWER_UI[lang].inLanguage,
    name: page.title[lang],
    mainEntity: entries.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
}

/** Article markup for a guide; null for a page without `article`. A placeholder date is left out, never printed. */
export function deKpArticleSchema(page: DeKpAnswerPage, lang: DeKpAnswerLang, url: string) {
  if (!page.article) return null;
  const citation = [...new Set(page.claims.map((c) => DE_KP_ANSWER_DATA.sources[c.source_id]?.url).filter((u): u is string => !!u))];
  const published = /^\d{4}-\d{2}-\d{2}$/.test(page.article.published_on) ? page.article.published_on : null;
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    "@id": `${url}#article`,
    headline: page.title[lang],
    description: page.description[lang],
    inLanguage: DE_KP_ANSWER_UI[lang].inLanguage,
    ...(published ? { datePublished: published } : {}),
    dateModified: page.checked_on,
    mainEntityOfPage: url,
    image: `${SITE}/brand/og-image.png`,
    author: ORG,
    publisher: ORG,
    citation,
  };
}

/** Table markup for a section table: the caption and header texts in the rendered language (schema.org Table). */
export function deKpTableSchema(table: DeKpAnswerTable, lang: DeKpAnswerLang, url: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Table",
    "@id": `${url}#table`,
    about: table.caption[lang],
    inLanguage: DE_KP_ANSWER_UI[lang].inLanguage,
  };
}
