/**
 * Germany answer pages (a-dekp-answers-1214): the sibling of src/lib/answer-pages/types.ts.
 * No `bank`, no `exams`, no conditions and no English slug: the Germany surface has no
 * Austrian sitting, no Austrian sample and one URL per page (English via ?lang=en).
 */
export type DeKpAnswerLang = "de" | "en";
export type Bilingual = { de: string; en: string };

export interface DeKpAnswerSource {
  url: string;
  label: string;
  edition: string;
  read_on: string;
  sha256: string | null;
}

/** One checked statement: the text the page relies on and where it is official. */
export interface DeKpAnswerClaim {
  id: string;
  /** Source id in the sources map, or "product" for a fact owned by MedPrüf code. */
  source_id: string;
  status: "official" | "not_confirmed" | "product";
  /** The supporting sentence as printed in the source (original language). */
  quote: string;
}

export interface DeKpAnswerLink {
  /** An https link, or a path inside /kenntnispruefung-deutschland (never an Austrian path). */
  href: string;
  label: Bilingual;
}

export interface DeKpAnswerSection {
  heading: Bilingual;
  paragraphs: Bilingual[];
  steps?: Bilingual[];
  links?: DeKpAnswerLink[];
  claims: string[];
}

export interface DeKpAnswerFaq {
  q: Bilingual;
  a: Bilingual;
  claims: string[];
}

export interface DeKpAnswerPage {
  id: string;
  /** URL segment under /kenntnispruefung-deutschland/antworten, stable once published. */
  slug: string;
  /** Question-shaped page title (the h1). */
  title: Bilingual;
  /** Search-result title, at most 60 characters before " | MedPrüf". */
  seo_title?: Bilingual;
  /** Meta description, at most 160 characters. */
  description: Bilingual;
  /** The short answer, two to four sentences. */
  answer: Bilingual;
  answer_claims: string[];
  sections: DeKpAnswerSection[];
  faq: DeKpAnswerFaq[];
  /** Slugs of other Germany answer pages this page points to. */
  related: string[];
  claims: DeKpAnswerClaim[];
  /** ISO date the content was last checked against its sources. */
  checked_on: string;
  /** Long-form guide: Article structured data. "PLACEHOLDER" until track-A fills the ship date. */
  article?: { published_on: string };
}

export interface DeKpAnswerData {
  schemaVersion: 1;
  sources: Record<string, DeKpAnswerSource>;
  pages: DeKpAnswerPage[];
}
