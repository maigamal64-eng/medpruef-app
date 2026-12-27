/**
 * assistant-1225 (SPEC section 5): the rules and words of the mentor's own page while `mentor_start_v3` is
 * on. Pure: no React, no I/O. German in Sie; every other app language reads English, like the a39 lines.
 *
 * Every starter brings its mode. A typed message goes out in "facts": the server searches the question
 * bank for a medical question in every mode (V2_TOOL_LINE in lib/mentor/v2/prompt.ts), and "facts" is the
 * one mode that asks for no question and no progress first.
 */
import type { AiHelpLastWrong, AiHelpWay } from "@/lib/ai-help/contract";
import { OFFICIAL_SITTINGS, viennaToday } from "@/lib/exam-dates";
import { dualLang } from "@/lib/first-five/lang";
import type { MentorUiLang } from "@/lib/i18n-mentor";
import type { MentorMode, MentorUsageState } from "@/lib/mentor/contract";
import type { MentorStarterWord } from "@/lib/mentor/telemetry";
import type { BankExam } from "@/lib/mentor/v2/learner-context";
import { a39T } from "./a39-copy";
import { mentorEntryHref } from "./entries/href";
import { parseMentorEntry, type MentorEntryContext } from "./entry";

export const MENTOR_START_COPY = {
  de: {
    locale: "de-AT",
    title: "Was möchten Sie verstehen?",
    aboutPaid: "Medizinische Themen, Ihre Übungsfragen, Termine und Fristen. Antworten aus der MedPrüf-Fragenbank und von offiziellen Seiten.",
    // find_questions reads only the free questions for a learner without Pro.
    aboutFree: "Ihre Übungsfragen und die medizinischen Themen darin, Termine und Fristen. Antworten aus Ihren freien Übungsfragen und von offiziellen Seiten.",
    aboutNoBank: "Ihre Übungsfragen, Termine und Fristen. Antworten aus der MedPrüf-Fragenbank und von offiziellen Seiten.",
    placeholder: "Thema, Frage oder Frist eingeben",
    placeholderNoBank: "Frage oder Frist eingeben",
    starters: "Womit möchten Sie beginnen?",
    ownLabel: "Ihre letzte falsche Antwort",
    topicLabel: "Ein Thema aus Ihrer Fragenbank",
    topicAction: "Erklären lassen",
    today: "Womit soll ich heute anfangen?",
    sitting: "Bis wann muss ich mich für den Stichprobentest am {date} in {place} anmelden?",
    dates: {
      kenntnispruefung: "Wann ist der nächste SIP4a-Termin und bis wann kann ich mich anmelden?",
      kmp_innsbruck: "Wann ist der nächste Stichprobentest und bis wann kann ich mich anmelden?",
      pharma: "Wann ist die nächste Prüfung in Rezeptierkunde und bis wann kann ich mich anmelden?",
    },
  },
  en: {
    locale: "en-GB",
    title: "What would you like to understand?",
    aboutPaid: "Medical topics, your practice questions, dates and deadlines. Answers from the MedPrüf question bank and from official pages.",
    aboutFree: "Your practice questions and the medical topics in them, dates and deadlines. Answers from your free practice questions and from official pages.",
    aboutNoBank: "Your practice questions, dates and deadlines. Answers from the MedPrüf question bank and from official pages.",
    placeholder: "Type a topic, question or deadline",
    placeholderNoBank: "Type a question or deadline",
    starters: "Where would you like to start?",
    ownLabel: "Your last wrong answer",
    topicLabel: "A topic from your question bank",
    topicAction: "Have it explained",
    today: "What should I start with today?",
    sitting: "What is the registration deadline for the Stichprobentest on {date} in {place}?",
    dates: {
      kenntnispruefung: "When is the next SIP4a sitting and what is the registration deadline?",
      kmp_innsbruck: "When is the next Stichprobentest and what is the registration deadline?",
      pharma: "When is the next Rezeptierkunde exam (pharmacology) and what is the registration deadline?",
    },
  },
} as const;

export function startCopy(lang: MentorUiLang) {
  return MENTOR_START_COPY[dualLang(lang)];
}

/**
 * One medical topic per bank that find_questions can answer. It reads active rows of the exam whose stem
 * holds the keyword (a learner without Pro: only free rows) and needs half of the model's words in the row.
 * Counted on production on 25 Dec 2026: active rows with the keyword in the stem. `freeId` is a row of the
 * free set whose explanation answers the question. Before changing one, ask it a few times in both
 * languages: a topic with a synonym fails (the model searches "Lungenembolie" for "Pulmonalembolie").
 */
export const TOPIC_STARTERS: Readonly<Record<BankExam, { keyword: string; freeId: number; de: string; en: string }>> = {
  // 10 rows, 1 of them free.
  kenntnispruefung: { keyword: "fontaine", freeId: 63767, de: "Welche Stadien nach Fontaine gelten als kritische Ischämie?", en: "Which Fontaine stages count as critical limb ischaemia?" },
  // 28 rows, 2 of them free.
  kmp_innsbruck: { keyword: "parkinson", freeId: 111253, de: "Welches Medikament eignet sich bei Parkinson mit Halluzinationen?", en: "Which drug suits Parkinson's disease with hallucinations?" },
  // 5 rows, 3 of them free.
  pharma: { keyword: "rivaroxaban", freeId: 110781, de: "Wie wirkt Rivaroxaban?", en: "How does rivaroxaban work?" },
};

/** `exam`: the bank the question is in, which need not be the learner's active one. */
export interface StarterQuestion { id: number; stem: string; selected: string | null; exam?: BankExam }
export interface MentorStarter {
  kind: MentorStarterWord;
  /** What is sent, word for word. */
  text: string;
  mode: MentorMode;
  question?: StarterQuestion;
}

/**
 * The Stichprobentest: the mentor gives its date only to a learner who names the university of their
 * application, and 16 of 16 answers called the date unconfirmed (T3-02). So the starter itself carries the
 * date and place of the next official sitting and asks for what depends on the university: the deadline.
 */
function datesText(exam: BankExam, lang: MentorUiLang, now: Date): string {
  const copy = startCopy(lang);
  const l = dualLang(lang);
  const next = exam === "kmp_innsbruck" ? OFFICIAL_SITTINGS.find((s) => s.exam_key === "stichprobentest" && s.date >= viennaToday(now)) : undefined;
  if (!next) return copy.dates[exam];
  const date = new Intl.DateTimeFormat(copy.locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${next.date}T00:00:00Z`));
  return copy.sitting.replace("{date}", date).replace("{place}", next.learner_label[l].replace("Stichprobentest ", ""));
}

/** The learner's own first. Without the bank route (MENTOR_V2_ENABLED off) a medical topic is refused, so none is offered. */
export function startersFor(i: { lastWrong: AiHelpLastWrong | null; exam: BankExam | null; v2: boolean; lang: MentorUiLang; now?: Date }): MentorStarter[] {
  const copy = startCopy(i.lang);
  // users.active_exam holds this value when the learner never chose.
  const exam = i.exam ?? "kenntnispruefung";
  return [
    ...(i.lastWrong ? [{ kind: "own_mistake" as const, text: a39T("starter_wrong", i.lang), mode: "explain" as const, question: { id: i.lastWrong.questionId, stem: i.lastWrong.stem, selected: i.lastWrong.selected, exam: i.lastWrong.exam } }] : []),
    ...(i.v2 ? [{ kind: "topic" as const, text: TOPIC_STARTERS[exam][dualLang(i.lang)], mode: "facts" as const }] : []),
    { kind: "dates", text: datesText(exam, i.lang, i.now ?? new Date()), mode: "facts" },
    { kind: "today", text: copy.today, mode: "study" },
  ];
}

const startHref = (q: StarterQuestion) => mentorEntryHref({ mode: "explain", from: "question", questionId: q.id, answered: true, ...(q.selected ? { selectedOptionText: q.selected } : {}) });
/** The query of the same question opened from its card, so a reload finds the question again. */
export const startSearch = (q: StarterQuestion): string => startHref(q).slice("/mentor".length);
/** The context the same question has when it is opened from its card. */
export const startEntry = (q: StarterQuestion): MentorEntryContext => parseMentorEntry(startSearch(q));

export type StartPhase = "loading" | "write" | "no_credits" | "paused";
/** `held`: writing waits although there are credits (the mentor rests, or a message limit runs). */
export function startPhase(usage: { status: string; state?: MentorUsageState }, held: boolean): StartPhase {
  if (usage.state === "none" || usage.state === "exhausted") return "no_credits";
  if (held || usage.state === "resting") return "paused";
  return usage.status === "loading" ? "loading" : "write";
}

export function aboutLine(lang: MentorUiLang, i: { v2: boolean; paid: boolean }): string {
  const copy = startCopy(lang);
  return !i.v2 ? copy.aboutNoBank : i.paid ? copy.aboutPaid : copy.aboutFree;
}
export const hasFullBank = (way: AiHelpWay): boolean => way === "chat";
