/**
 * assistant-1225: the words server and client share for the help on the answered card and the mentor's
 * start page (SPEC sections 2 to 5). Pure: no React, no I/O, safe in both bundles.
 */
import type { BankExam } from "@/lib/mentor/v2/learner-context";

/** How this learner can get a new answer about the card in front of them. */
export const AI_HELP_WAYS = ["chat", "credits", "confirm", "none"] as const;
export type AiHelpWay = (typeof AI_HELP_WAYS)[number];

/** GET /api/ai-help/switches. */
export interface AiHelpSwitches { card: boolean; start: boolean; way: AiHelpWay }
export const AI_HELP_OFF: AiHelpSwitches = Object.freeze({ card: false, start: false, way: "none" });

/** What the learner asks for. "own" carries their typed question; every other user turn is written by the server. */
export const AI_HELP_KINDS = ["why", "simpler", "memory", "examiner", "language", "own"] as const;
export type AiHelpKind = (typeof AI_HELP_KINDS)[number];

/** Languages a card answer can be asked in (the language chip). */
export const AI_HELP_LANGS = ["de", "en", "ar", "ru", "uk", "tr", "fr", "sr"] as const;
export type AiHelpLang = (typeof AI_HELP_LANGS)[number];

/**
 * The `help` object of POST /api/ai-chat. Send `messages` as before beside it (the card's thread, or the
 * app's first prompt): if the switch went off in between, the server ignores `help` and answers as today.
 */
export interface AiHelpRequest {
  kind: AiHelpKind;
  /** The chosen option texts, exactly as shown. The server keeps only texts that are options of the question. */
  selected?: string[];
  /** Needed for "language"; optional elsewhere (the answer stays in the chip's language). */
  lang?: AiHelpLang;
}

/**
 * GET /api/ai-help/start. `selected`: option texts joined with "; ", as the explain entry takes them; null when
 * too long for it. `exam`: the bank the question is in, for the way back to it.
 */
export interface AiHelpLastWrong { questionId: number; stem: string; selected: string | null; exam?: BankExam }
/** `exam`: the learner's chosen exam bank, null when unknown. */
export interface AiHelpStart { lastWrong: AiHelpLastWrong | null; exam: BankExam | null }

/** Outcome of the answered card, for events ("open": nothing was graded). */
export const AI_HELP_OUTCOMES = ["wrong", "partly", "right", "open"] as const;
export type AiHelpOutcome = (typeof AI_HELP_OUTCOMES)[number];

export const AI_HELP_MS_BUCKETS = ["lt1s", "1to3s", "3to6s", "6to10s", "gt10s"] as const;
export type AiHelpMsBucket = (typeof AI_HELP_MS_BUCKETS)[number];

/** Waiting time as a word (the event carries no exact time). */
export function aiHelpMsBucket(ms: number): AiHelpMsBucket {
  if (ms < 1_000) return "lt1s";
  if (ms < 3_000) return "1to3s";
  if (ms < 6_000) return "3to6s";
  if (ms < 10_000) return "6to10s";
  return "gt10s";
}
