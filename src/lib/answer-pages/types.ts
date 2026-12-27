import type { OfficialExamKey } from "@/lib/exam-dates";
import type { ExamSourceId } from "@/lib/topics";

export type AnswerLang = "de" | "en";
export type Bilingual = { de: string; en: string };

/** A predicate the page or an FAQ item needs before it may render. */
/** mentor_included_copy (a-flip-copy-fixes-1018): a page that says every Pro plan includes Mentor credits. */
export type AnswerCondition = "mentor_public_copy" | "mentor_included_copy" | "referral_mentor_credits" | "reverse_trial_copy";

export interface AnswerSource {
  url: string;
  label: string;
  edition: string;
  read_on: string;
  sha256: string | null;
}

/** One checked statement: the text the page relies on and where it is official. */
export interface AnswerClaim {
  id: string;
  /** Source id in the sources map, or "product" for a fact owned by MedPrüf code. */
  source_id: string;
  status: "official" | "not_confirmed" | "product";
  /** The supporting sentence as printed in the source (original language). */
  quote: string;
}

export interface AnswerLink {
  href: string;
  label: Bilingual;
}

export interface AnswerSection {
  /**
   * Shown in this language only (a-seo-articles-en-1019: notes that help English
   * readers, such as the German terms of the procedure). The other language stays "".
   */
  only?: AnswerLang;
  heading: Bilingual;
  paragraphs: Bilingual[];
  /** Ordered list items, rendered after the paragraphs. */
  steps?: Bilingual[];
  links?: AnswerLink[];
  /**
   * Source-stamped table (kr-1, itemised costs): one row per item with its official amount,
   * who sets it, and its source link with the date it was read. A row with no confirmed amount
   * says so in the amount cell; the table never carries a MedPrüf price.
   */
  table?: AnswerTable;
  claims: string[];
}

export interface AnswerTable {
  /** Four column heads: item, amount, who sets it, source and read date. */
  head: Bilingual[];
  rows: { item: Bilingual; amount: Bilingual; set_by: Bilingual; source: { href: string; label: Bilingual; read_on: string } }[];
}

export type AnswerFaq =
  | { kind: "text"; q: Bilingual; a: Bilingual; claims: string[]; when?: AnswerCondition; only?: AnswerLang }
  /** Answered by code from OFFICIAL_SITTINGS on every request, never by copy. */
  | { kind: "next_sitting"; exam: OfficialExamKey };

export interface AnswerPage {
  id: string;
  /** URL segment under /blog. German, stable once published. */
  slug: string;
  /**
   * English URL segment under /blog (a-seo-articles-en-1019), stable once published.
   * Without it the English version is the German URL with ?lang=en.
   */
  en_slug?: string;
  /** Question bank the free-sample link opens. */
  bank: ExamSourceId;
  /** Exams whose next official sitting leads the page, in display order. */
  exams: OfficialExamKey[];
  requires?: AnswerCondition[];
  /** Question-shaped page title (the h1). */
  title: Bilingual;
  /**
   * Search-result title (a-search-fixes-1027), when the query wording differs
   * from the question-shaped h1. At most 60 characters before " | MedPrüf".
   */
  seo_title?: Bilingual;
  /** Meta description, at most 160 characters. */
  description: Bilingual;
  /**
   * Opening above the date box (pages-1228): plain lines, then one short overview with
   * its own heading. For a page whose question is not about the next sitting.
   */
  intro?: { lines: Bilingual[]; heading: Bilingual; paragraphs: Bilingual[]; links: AnswerLink[]; claims: string[] };
  /** The short answer right under the lead, two to four sentences. */
  answer: Bilingual;
  answer_claims: string[];
  sections: AnswerSection[];
  faq: AnswerFaq[];
  /** Existing deeper pages this page points to. */
  related: string[];
  claims: AnswerClaim[];
  /** ISO date the content was last checked against its sources. */
  checked_on: string;
  /** Excluded from llms.txt (the mentor product stays out of agent files, a39). */
  llms?: false;
  /**
   * Long-form guide (a-seo-articles-1019): Article structured data, a study-plan
   * next step and the /landing guide list. Date the guide first went live.
   */
  article?: { published_on: string };
  /**
   * Exam-week guide (a-guides-examweek-1029): the free-sample block sits right
   * under the short answer, the page leads the link hub of its bank page and of
   * /kenntnispruefung-wien, and its seo_title may name {nextSittingMonth}.
   */
  exam_week?: true;
  /**
   * The free-sample block sits right under the short answer (a-screens-cut-1228),
   * without anything else an exam-week guide does. Never together with exam_week.
   */
  sample_early?: true;
  /**
   * Campaign tag of the free-sample link (a-sipfeb-answers-1221): with it the link
   * carries utm_source=answer_page, this utm_campaign and the page slug as utm_content.
   */
  sample_campaign?: string;
}

export interface AnswerPagesData {
  schemaVersion: 1;
  sources: Record<string, AnswerSource>;
  pages: AnswerPage[];
}
