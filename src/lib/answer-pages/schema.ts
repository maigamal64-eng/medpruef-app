// FAQPage structured data for an answer page. Built from the same entries the
// page shows, in the rendered language, so markup and visible text agree.
import { FREE_TIER } from "@/lib/content-truth";
import { MENTOR_GRACE_DAYS } from "@/lib/mentor-public/ladder";
import { REFERRAL_MENTOR_CREDITS, REFERRAL_MENTOR_EXPIRY_DAYS, REFERRAL_MENTOR_MONTHLY_CAP } from "@/lib/referral-mentor-credits";
import { REVERSE_TRIAL_DAYS } from "@/lib/pricing-v2/constants";
import { formatGuidanceDate } from "@/lib/guidance/facts";
import { answerLead } from "./lead";
import { SITTING_PLACEHOLDERS } from "./sitting-values";
import { ANSWER_UI, nextSittingAnswer, nextSittingQuestion } from "./copy";
import { ANSWER_DATA, answerPath, fillPlaceholders, shownIn, visibleFaq } from "./registry";
import type { AnswerLang, AnswerPage } from "./types";

/** Values copy may name only through a placeholder, so the number has one owner. */
export const ANSWER_PLACEHOLDERS: Record<string, string | number> = {
  freeQuestions: FREE_TIER.questions_per_exam_type,
  mentorGraceDays: MENTOR_GRACE_DAYS,
  referralCredits: REFERRAL_MENTOR_CREDITS,
  referralCreditDays: REFERRAL_MENTOR_EXPIRY_DAYS,
  referralMonthlyCap: REFERRAL_MENTOR_MONTHLY_CAP,
  DAYS: REVERSE_TRIAL_DAYS,
  // The Vienna Gerichtsmedizin textbook as the university cites it: its year is no exam date (gm-format-1230).
  gmTextbook: "Hochmeister, Grassberger, Stimpfl (2007)",
  ...SITTING_PLACEHOLDERS,
  // The day the February page read the calendar: its own source entry (a-sipfeb-answers-1221).
  ...(ANSWER_DATA.sources["sf-kalender"] ? {
    sipCalendarReadDe: formatGuidanceDate(ANSWER_DATA.sources["sf-kalender"].read_on, "de"),
    sipCalendarReadEn: formatGuidanceDate(ANSWER_DATA.sources["sf-kalender"].read_on, "en"),
  } : {}),
};
export const fill = (text: string) => fillPlaceholders(text, ANSWER_PLACEHOLDERS);

export interface FaqEntry { q: string; a: string }

export function faqEntries(page: AnswerPage, lang: AnswerLang, now: Date, env: Record<string, string | undefined> = process.env): FaqEntry[] {
  return visibleFaq(page, env).filter((item) => item.kind !== "text" || shownIn(item, lang)).map((item) => {
    if (item.kind === "next_sitting") {
      const [entry] = answerLead([item.exam], now);
      return { q: nextSittingQuestion(item.exam, lang), a: nextSittingAnswer(entry, lang, now) };
    }
    return { q: fill(item.q[lang]), a: fill(item.a[lang]) };
  });
}

export function faqPageSchema(page: AnswerPage, lang: AnswerLang, url: string, entries: FaqEntry[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${url}#faqpage`,
    inLanguage: ANSWER_UI[lang].inLanguage,
    name: page.title[lang],
    mainEntity: entries.map(({ q, a }) => ({
      "@type": "Question",
      name: q,
      acceptedAnswer: { "@type": "Answer", text: a },
    })),
  };
}

const SITE = "https://medpruf.com";
const ORG = { "@type": "Organization", name: "MedPrüf", url: SITE, logo: `${SITE}/brand/logo-mark.png` };

/**
 * Article structured data for a long-form guide (a-seo-articles-1019), in the
 * rendered language. MedPrüf is author and publisher; every official source the
 * page quotes is listed as a citation. Null for a page without `article`.
 */
export function articleSchema(page: AnswerPage, lang: AnswerLang, url: string) {
  if (!page.article) return null;
  const citation = [...new Set(page.claims.map((c) => ANSWER_DATA.sources[c.source_id]?.url).filter((u): u is string => !!u))];
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    "@id": `${url}#article`,
    headline: page.title[lang],
    description: page.description[lang],
    inLanguage: ANSWER_UI[lang].inLanguage,
    datePublished: page.article.published_on,
    dateModified: page.checked_on,
    mainEntityOfPage: url,
    image: `${SITE}/brand/og-image.png`,
    author: ORG,
    publisher: ORG,
    citation,
    // a-seo-articles-en-1019: a guide with its own English URL names its other language.
    ...(page.en_slug
      ? lang === "en"
        ? { translationOfWork: { "@id": `${SITE}${answerPath(page, "de")}#article` } }
        : { workTranslation: { "@id": `${SITE}${answerPath(page, "en")}#article` } }
      : {}),
  };
}

/** JSON for a <script type="application/ld+json">: `<` escaped so text can never close the tag. */
export function jsonLdText(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
