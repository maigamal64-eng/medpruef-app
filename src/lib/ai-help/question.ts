/**
 * assistant-1225: the options of a stored question as the learner sees them, and what they chose.
 * One place for the card help, the answer fixes and the mentor's start route. Pure, server side.
 */
import { filterDisplayableChoices } from "@/lib/mcq";
import type { AiHelpOutcome } from "./contract";

export interface BankOption { text: string; correct: boolean }
export interface BankOptionRow { answer?: string | null; choices?: unknown; distractors?: unknown }

/**
 * Same rule as attachOptions in /api/questions: two or more structured choices, else the answer with
 * three stored distractors, else none (an open question). Texts are trimmed.
 */
export function questionOptions(row: BankOptionRow): BankOption[] {
  const choices = Array.isArray(row.choices) ? (row.choices as Array<{ text?: unknown; correct?: unknown } | null>) : [];
  if (choices.length >= 2) {
    return filterDisplayableChoices(choices.map((c) => ({ text: typeof c?.text === "string" ? c.text.trim() : "", correct: c?.correct === true }))).filter((c) => c.text !== "");
  }
  const distractors = Array.isArray(row.distractors) ? row.distractors.filter((d): d is string => typeof d === "string" && d.trim() !== "") : [];
  const answer = (row.answer ?? "").trim();
  if (distractors.length < 3 || !answer) return [];
  return [{ text: answer, correct: true }, ...distractors.slice(0, 3).map((d) => ({ text: d.trim(), correct: false }))];
}

export interface LearnerChoice {
  /** "open": nothing gradable was chosen (open question, or no text matched an option). */
  outcome: AiHelpOutcome;
  chosen: string[];
  /** Chosen, but not right. */
  wrong: string[];
  /** Right, but not chosen. */
  missed: string[];
}

/**
 * The learner's options, taken from the question itself: a sent text counts only when it is exactly an
 * option (after trimming). Everything else is dropped here and never reaches a prompt.
 */
export function matchSelected(selected: unknown, options: readonly BankOption[]): LearnerChoice {
  const sent = new Set((Array.isArray(selected) ? selected : []).filter((s): s is string => typeof s === "string").map((s) => s.trim()));
  const picked = options.filter((o) => sent.has(o.text));
  const right = options.filter((o) => o.correct);
  const chosen = [...new Set(picked.map((o) => o.text))];
  if (chosen.length === 0 || right.length === 0) return { outcome: "open", chosen: [], wrong: [], missed: [] };
  const wrong = [...new Set(picked.filter((o) => !o.correct).map((o) => o.text))];
  const missed = right.filter((o) => !sent.has(o.text)).map((o) => o.text);
  const outcome = wrong.length === 0 && missed.length === 0 ? "right" : wrong.length === chosen.length ? "wrong" : "partly";
  return { outcome, chosen, wrong, missed };
}
