/**
 * assistant-1225 (SPEC section 8): every string of the help on the answered card. German in Sie; every
 * other app language reads the English column. The AI badge, the "can be wrong" line, the report link and
 * the failure lines keep their owners (ai-chat-copy.ts, i18n.ts).
 */
import type { AiHelpLang } from "@/lib/ai-help/contract";
import { dualLang } from "@/lib/first-five/lang";

export const AI_HELP_COPY = {
  de: {
    /** Clock times ("Ab 01:00 Uhr geht es weiter"). */
    locale: "de-AT",
    // The door in the quiz footer. The short form is for narrow phones; the spoken name starts with the words on the button.
    doorWhy: "Warum falsch?",
    doorWhyAria: "Warum falsch? Erklärung zu Ihrer Antwort",
    doorBrief: "Kurz erklären",
    doorBriefAria: "Kurz erklären, warum diese Antwort richtig ist",
    doorShow: "Erklärung zeigen",
    doorShowShort: "Erklärung",
    // The panel in the tab KI-Erklärung.
    heading: "Erklärung zu Ihrer Antwort",
    headingPlain: "KI-Erklärung",
    yourChoice: "Ihre Wahl:",
    correct: "Richtig:",
    markRight: "richtig",
    markWrong: "falsch",
    comparing: "Ihre Antwort wird mit der richtigen verglichen",
    writing: "Die Erklärung wird geschrieben",
    looking: "Die Erklärung wird geladen",
    slow: "Dauert etwas länger",
    ready: "Die Erklärung ist da.",
    helped: "Hat das geholfen?",
    yes: "Ja",
    no: "Nein",
    yesAria: "Ja, die Erklärung hat geholfen",
    noAria: "Nein, die Erklärung hat nicht geholfen",
    thanks: "Danke",
    followUps: "Weiterfragen",
    simpler: "Einfacher erklären",
    memory: "Merksatz",
    examiner: "Was könnte als Nächstes gefragt werden?",
    ownPlaceholder: "Eigene Frage zu dieser Karte",
    ownAria: "Eigene Frage zu dieser Karte stellen",
    ownSend: "Frage senden",
    you: "Sie:",
    // Without Pro.
    noStored: "Für diese Frage ist noch keine KI-Erklärung hinterlegt.",
    otherLang: "Dieser Text liegt nur auf Englisch vor.",
    askMentor: "Vom KI-Mentor erklären lassen",
    aboutPro: "Mehr über Pro",
    confirmMail: "Bestätigen Sie Ihre E-Mail-Adresse. Danach können Sie sich Ihre Antworten erklären lassen.",
    sheetSending: "Ihre Frage wird vorbereitet",
  },
  en: {
    locale: "en-GB",
    doorWhy: "Why wrong?",
    doorWhyAria: "Why wrong? Explanation of your answer",
    doorBrief: "Explain briefly",
    doorBriefAria: "Explain briefly why this answer is right",
    doorShow: "Show explanation",
    doorShowShort: "Explanation",
    heading: "Explanation of your answer",
    headingPlain: "AI explanation",
    yourChoice: "Your choice:",
    correct: "Correct:",
    markRight: "right",
    markWrong: "wrong",
    comparing: "Comparing your answer with the right one",
    writing: "Writing the explanation",
    looking: "Loading the explanation",
    slow: "Taking a little longer",
    ready: "The explanation is ready.",
    helped: "Did this help?",
    yes: "Yes",
    no: "No",
    yesAria: "Yes, the explanation helped",
    noAria: "No, the explanation did not help",
    thanks: "Thank you",
    followUps: "Ask further",
    simpler: "Explain more simply",
    memory: "Memory aid",
    examiner: "What could be asked next?",
    ownPlaceholder: "Your own question about this card",
    ownAria: "Ask your own question about this card",
    ownSend: "Send question",
    you: "You:",
    noStored: "There is no AI explanation stored for this question yet.",
    otherLang: "This text is available in German only.",
    askMentor: "Have the AI mentor explain it",
    aboutPro: "More about Pro",
    confirmMail: "Confirm your email address. After that you can have your answers explained.",
    sheetSending: "Preparing your question",
  },
} as const;

export type AiHelpCopy = (typeof AI_HELP_COPY)[keyof typeof AI_HELP_COPY];

export function aiHelpCopy(lang: string): AiHelpCopy {
  return AI_HELP_COPY[dualLang(lang)];
}

/** The language chip, each in its own language. */
export const LANGUAGE_CHIP: Readonly<Record<AiHelpLang, string>> = {
  de: "Auf Deutsch",
  en: "In English",
  ar: "بالعربي",
  ru: "По-русски",
  uk: "Українською",
  tr: "Türkçe",
  fr: "En français",
  sr: "Na srpskom",
};
