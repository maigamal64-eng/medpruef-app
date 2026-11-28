import type { Bilingual } from "@/lib/answer-pages/types";

/**
 * a-answers-b6-1127 deliverable 2: the "SIP 4a and Anki" section on /exam-formats/sip4a
 * (queries "sip4a", "sip 4a anki"). Every statement is either a rule already shown on the
 * page above with its source (MC and KAF forms, the Bescheid and the current notice
 * govern) or a product statement taken from MEDPRUF-SOT and the approved bank wording
 * (curated practice questions, no official exam items, no full coverage, no graded KAF mode).
 * It names no third-party deck and states no ÖÄK date, fee or format, no sitting date and no price.
 */
export const SIP4A_ANKI_COPY = {
  heading: { de: "SIP 4a und Anki: Reicht ein Kartendeck?", en: "SIP 4a and Anki: is a card deck enough?" } satisfies Bilingual,
  paragraphs: [
    {
      de: "Wer nach „SIP 4a Anki“ sucht, will meist wissen, ob Multiple-Choice-Karten genügen. Die Regeln oben nennen zwei Frageformen: MC mit fünf Optionen und KAF, also selbst formulierte Kurzantworten ohne Auswahl. Ein reines MC-Kartendeck übt nur die erste Form.",
      en: "Anyone searching for “SIP 4a Anki” usually wants to know whether multiple-choice cards are enough. The rules above name two question forms: MC with five options, and KAF, which means short answers you write yourself without choices. A pure MC card deck practises only the first form.",
    },
    {
      de: "Das Übungsangebot von MedPrüf für die SIP4a besteht aus kuratierten Multiple-Choice-Übungsfragen mit SIP4a/SIP5a-basierten Quellen. Es sind keine offiziellen Prüfungsfragen, die Sammlung deckt die Prüfung nicht vollständig ab, und einen manuell bewerteten KAF-Modus gibt es nicht.",
      en: "MedPrüf's practice for SIP4a consists of curated multiple-choice practice questions with SIP4a/SIP5a-based sources. They are not official exam questions, the collection does not cover the exam completely, and there is no manually graded KAF mode.",
    },
    {
      de: "Karten aus anderen Quellen bewerten wir nicht. Unabhängig vom Medium gilt: Für Nostrifikantinnen und Nostrifikanten sind der Bescheid und die aktuelle Ausschreibung maßgeblich, wie in der Regel „Bestehen und Teilwiederholung“ oben.",
      en: "We do not assess cards from other sources. Whatever the medium, the same holds: for nostrification applicants the Bescheid and the current exam notice govern, as in the rule “Passing and repeating parts” above.",
    },
  ] satisfies Bilingual[],
  cta: { de: "Kostenlos mit SIP4a- und SIP5a-Fragen üben", en: "Practise free with SIP4a and SIP5a questions" } satisfies Bilingual,
  ctaHref: "/kenntnispruefung-wien?utm_source=exam_formats&utm_medium=site&utm_campaign=sip4a_anki",
} as const;
