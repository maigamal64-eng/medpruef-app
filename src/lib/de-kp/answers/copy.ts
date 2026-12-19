/**
 * Interface strings of the Germany answer pages (a-dekp-answers-1214). Lives under
 * src/lib/de-kp so the never-say boundary test reads it. Formal Sie, no dashes, no price.
 */
import type { DeKpAnswerLang } from "./types";

export const DE_KP_ANSWER_UI = {
  de: {
    kicker: "Kurze Antwort",
    articleKicker: "Ratgeber",
    answerHeading: "Die Antwort",
    articleAnswerHeading: "Das Wichtigste in Kürze",
    faqHeading: "Häufige Fragen",
    sourcesHeading: "Quellen",
    relatedHeading: "Weiterlesen",
    guidesHeading: "Ratgeber",
    allAnswers: "Weitere kurze Antworten",
    checked: "Inhalt geprüft am",
    read: "gelesen am",
    pageChecked: "Seite geprüft am",
    inLanguage: "de",
    notConfirmed: "Nicht bestätigt",
    back: "Zurück zur Kenntnisprüfung (Deutschland)",
    freeHeading: "Den Fall selbst üben",
    freeText: "Ein vollständiger Fall ist kostenlos, mit Konto und ohne Karte: Anamnese, schriftlicher Bericht und mündliche Fragen, mit einem Lösungsraster zum Selbstbewerten. Die körperliche Untersuchung und das Prüfungsgespräch lassen sich im Text nicht üben.",
    freeCta: "Kostenlosen Fall üben",
    landingLink: "Kenntnisprüfung (Deutschland): Fälle üben",
  },
  en: {
    kicker: "Short answer",
    articleKicker: "Guide",
    answerHeading: "The answer",
    articleAnswerHeading: "In short",
    faqHeading: "Frequently asked questions",
    sourcesHeading: "Sources",
    relatedHeading: "Read more",
    guidesHeading: "Guides",
    allAnswers: "More short answers",
    checked: "Content checked on",
    read: "read on",
    pageChecked: "page checked on",
    inLanguage: "en",
    notConfirmed: "Not confirmed",
    back: "Back to the Kenntnisprüfung (Germany)",
    freeHeading: "Practise the case yourself",
    freeText: "One complete case is free, with an account and no card: history, written report and oral questions, with an answer key you mark yourself against. The physical examination and the exam conversation cannot be practised in text.",
    freeCta: "Practise the free case",
    landingLink: "Kenntnisprüfung (Germany): practise cases",
  },
} as const satisfies Record<DeKpAnswerLang, Record<string, string>>;

/** Heading and lead line of the "Antworten" block on the landing. */
export const DE_KP_ANSWERS_BLOCK = {
  de: { heading: "Antworten zur Kenntnisprüfung", lead: "Kurze Antworten aus dem Gesetzestext, mit Quelle und Lesedatum." },
  en: { heading: "Answers about the Kenntnisprüfung", lead: "Short answers from the legal text, with source and read date." },
} as const satisfies Record<DeKpAnswerLang, { heading: string; lead: string }>;
