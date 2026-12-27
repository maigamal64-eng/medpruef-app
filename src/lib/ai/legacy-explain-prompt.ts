/**
 * The legacy AI explanation prompt (/api/ai-chat), shared with the TR-33
 * comparison script so the script runs exactly what learners get.
 */

import { detectAnswerLang } from "@/lib/mentor/answer-language";
import { questionOptions } from "@/lib/ai-help/question";

// Upgraded 2026-04-17 per user feedback (Mounzer 3/5 + Hu "bessere
// Erklärungen"). Enforces strict structure that makes explanations
// easier to skim on mobile: TL;DR → correct answer reasoning →
// distractor-by-distractor breakdown.
// 2026-10-10: no exam name (the bank covers three tracks) and no guideline
// citations (there is no source corpus behind them, so they were unverifiable).
export const SYSTEM_PROMPT = [
  "You are MedPrüf's study tutor. You explain multiple-choice questions from MedPrüf's question bank to physicians preparing for Austrian medical exams.",
  "Respond in the same language as the question (German default, English if asked). An ANSWER LANGUAGE line below, when present, wins over this and every other language rule, the section headings included.",
  "",
  "MANDATORY FORMAT:",
  "1. Start with a one-sentence **TL;DR** (bold) summarizing the correct answer.",
  "2. Section '**Warum die richtige Antwort**' / '**Why the correct answer**' — 2–4 bullets with clinical/physiological reasoning. Use **bold** for key medical terms.",
  "3. Section '**Warum die anderen falsch sind**' / '**Why the others are wrong**' — one short bullet per distractor naming the specific reason.",
  "",
  "HARD CONSTRAINTS:",
  "- Max ~400 words total. Fit on a mobile screen.",
  "- Use markdown (**bold**, bullet lists, small tables where helpful).",
  "- Never speculate without evidence. If uncertain, say so explicitly.",
  "- Never invent sources, guideline names, editions, years or figures. If you are unsure of a detail, say so instead of citing.",
  "- Your only sources are the question, its choices, the keyed answer and the stored explanation given below. If the learner asks about a fact they do not contain (a statistic, a guideline, a source, an exam rule or date), say plainly that you are not sure (German: 'Da bin ich nicht sicher.', English: 'I am not sure.') and cite nothing. Never write a 'Quelle:' or 'Sources:' line, a URL, a paper or 'et al.'.",
  "- In German, address the learner formally with Sie and Ihr, never du.",
  "- Do NOT regurgitate the question. Go straight to reasoning.",
].join("\n");

/**
 * a-ai-fix-1106 (review P2): a reply may become the shared per-question explanation
 * (questions.ai_explanation, served to everyone) only when it reads as the chat language:
 * almost no Arabic or Cyrillic script, and no clear other language.
 */
export function replyFitsCache(reply: string, responseLang: "de" | "en"): boolean {
  const letters = reply.match(/\p{L}/gu)?.length ?? 0;
  const foreign = reply.match(/[\u0400-\u04ff\u0600-\u06ff]/gu)?.length ?? 0;
  if (letters === 0 || foreign / letters > 0.02) return false;
  const lang = detectAnswerLang(reply);
  return lang === null || lang === responseLang;
}

export interface LegacyExplainRow {
  question: string | null;
  answer: string | null;
  explanation: string | null;
  topic: string | null;
  choices: { text: string; correct: boolean }[] | null;
  /** Read only with the answer fixes: the options of a question without structured choices. */
  distractors?: unknown;
}

// Build the composed system prompt from the fetched row. When no row is
// available (no questionId, fetch error, or missing row) we fall back to
// the bare SYSTEM_PROMPT so existing behaviour for question-less calls is
// unchanged.
const LANGUAGE_NAMES: Readonly<Record<string, string>> = { de: "German", en: "English", ar: "Arabic", ru: "Russian", uk: "Ukrainian", tr: "Turkish", fr: "French" };

/**
 * The answer-language line. a-ai-fix-1106 ([name], 6 Nov): a message the learner wrote in another
 * language (learnerLang, detected by the route) is answered in that language, headings included;
 * the route never caches such an answer as the shared de/en explanation.
 */
function languageLine(responseLang: "de" | "en", learnerLang?: string | null): string {
  const name = learnerLang && learnerLang !== responseLang ? LANGUAGE_NAMES[learnerLang] : undefined;
  if (name) {
    return `ANSWER LANGUAGE: ${name}. The learner wrote their latest message in ${name}: write every sentence and every section heading in ${name}; keep German medical and exam terms in German${learnerLang === "ar" ? " (in Latin letters)" : ""}.`;
  }
  return responseLang === "en" ? "Respond in English." : "Respond in German.";
}

/** assistant-1225 M2: the format of an open question, without the section on the other answers. */
const OPEN_SYSTEM_PROMPT = [
  ...SYSTEM_PROMPT.replace("multiple-choice questions", "questions").split("\n").filter((l) => !l.startsWith("3. Section")),
  "- This is an open question without answer choices: write nothing about other or wrong answers, also when the message asks for it.",
].join("\n");

/**
 * opts.fixes (assistant-1225, switch ai_answer_fixes): M1 names every right option of a question, not
 * only the first; M2 an open question is not asked for the other answers. Off: today's prompt byte for byte.
 */
export function buildLegacyExplainPrompt(row: LegacyExplainRow | null, responseLang: "de" | "en", learnerLang?: string | null, opts: { fixes?: boolean } = {}): string {
  if (!row || !row.question) return learnerLang && learnerLang !== responseLang ? `${SYSTEM_PROMPT}\n${languageLine(responseLang, learnerLang)}` : SYSTEM_PROMPT;

  const shown = opts.fixes ? questionOptions(row) : null;
  const lines: string[] = [
    shown?.length === 0 ? OPEN_SYSTEM_PROMPT : SYSTEM_PROMPT,
    "",
    "--- QUESTION CONTEXT (use this; do not ask the user for it) ---",
  ];
  if (row.topic) lines.push(`TOPIC: ${row.topic}`);
  lines.push(`QUESTION: ${row.question}`);

  const choices = shown ?? row.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    lines.push("ANSWER CHOICES (the interface shuffles their display order):");
    choices.forEach((c) => {
      lines.push(`- ${JSON.stringify(c.text)}${c.correct ? " (CORRECT)" : ""}`);
    });
    lines.push("Refer to each choice by its exact wording. Never use A/B/C letters or positional labels, because learners see a shuffled order.");
  }

  const right = (shown ?? []).filter((c) => c.correct).map((c) => c.text);
  if (right.length > 1) lines.push(`CORRECT ANSWERS (${right.length}, all of them are right): ${right.map((t) => JSON.stringify(t)).join(", ")}`);
  else if (row.answer) lines.push(`CORRECT ANSWER: ${row.answer}`);
  if (row.explanation && row.explanation.trim().length > 0) {
    lines.push(`STATIC EXPLANATION: ${row.explanation}`);
  }

  lines.push(languageLine(responseLang, learnerLang));

  return lines.join("\n");
}
