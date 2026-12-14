import raw from "./pages.data.json";
import articlesRaw from "./pages.articles.json";
import type { DeKpAnswerData, DeKpAnswerLang, DeKpAnswerPage } from "./types";

// Answer pages and the guide live in two files so batches append without touching each other;
// one registry serves both. Nothing here is ever added to src/lib/answer-pages (Austrian registry).
const answers = raw as DeKpAnswerData;
const articles = articlesRaw as DeKpAnswerData;
export const DE_KP_ANSWER_DATA: DeKpAnswerData = {
  schemaVersion: 1,
  sources: { ...answers.sources, ...articles.sources },
  pages: [...answers.pages, ...articles.pages],
};
export const DE_KP_ANSWER_PAGES: readonly DeKpAnswerPage[] = DE_KP_ANSWER_DATA.pages;
export const DE_KP_ANSWER_BASE_PATH = "/kenntnispruefung-deutschland/antworten";
export const DE_KP_ANSWER_CAMPAIGN = "dekp-answers";

export function findDeKpAnswerPage(slug: string): DeKpAnswerPage | null {
  return DE_KP_ANSWER_PAGES.find((p) => p.slug === slug) ?? null;
}

/** Tracking tail on every link we own on these pages (campaign dekp-answers). */
export function answerUtm(source: string): string {
  return `utm_source=${source}&utm_medium=site&utm_campaign=${DE_KP_ANSWER_CAMPAIGN}`;
}

/** The page's path in `lang`, with ?lang=en for English and the tracking tail when a source is named. */
export function deKpAnswerPath(page: Pick<DeKpAnswerPage, "slug">, lang: DeKpAnswerLang = "de", utmSource?: string): string {
  const query = [lang === "en" ? "lang=en" : "", utmSource ? answerUtm(utmSource) : ""].filter(Boolean).join("&");
  return `${DE_KP_ANSWER_BASE_PATH}/${page.slug}${query ? `?${query}` : ""}`;
}

/** Same for a Germany path that is not an answer page (landing, free cases). */
export function deKpLinkWithUtm(path: string, lang: DeKpAnswerLang, utmSource: string): string {
  const query = [lang === "en" ? "lang=en" : "", answerUtm(utmSource)].filter(Boolean).join("&");
  return `${path}?${query}`;
}

/** Fill code-owned values into copy; unknown placeholders stay visible so a test catches them. */
export function fillDeKpPlaceholders(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}
