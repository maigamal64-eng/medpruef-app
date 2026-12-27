/**
 * assistant-1225 (SPEC section 3): the rules of the help on the answered card. Pure: no React, no I/O.
 * What the door says, what the tab offers for each way, which follow ups and which language chip show.
 */
import { AI_HELP_LANGS, type AiHelpKind, type AiHelpLang, type AiHelpOutcome, type AiHelpWay } from "@/lib/ai-help/contract";
import { gradeSelection } from "@/lib/practice-exam-state";

export interface CardOption { text: string; correct: boolean }

/** "open": nothing was graded (open question, or a review card the learner left empty). */
export function cardOutcome(options: readonly CardOption[], selected: readonly number[]): AiHelpOutcome {
  if (options.length < 2 || selected.length === 0) return "open";
  return ({ correct: "right", partial: "partly", wrong: "wrong" } as const)[gradeSelection(options, selected).state];
}

export type DoorLabel = "why" | "brief" | "show";
/** `opened`: the way the explanation of this card was opened, null before. It stays reachable even when the way is used up. */
export function doorShape(i: { card: boolean; way: AiHelpWay; outcome: AiHelpOutcome; opened: AiHelpWay | null }): { label: DoorLabel; dialog: boolean } | null {
  if (!i.card || (i.way === "none" && !i.opened)) return null;
  const label = i.opened ? "show" : i.outcome === "wrong" || i.outcome === "partly" ? "why" : "brief";
  return { label, dialog: (i.opened ?? i.way) === "credits" };
}

/** The strip above the answer; null for an open question (its answer already stands right above the tabs). */
export function stripRows(options: readonly CardOption[], selected: readonly number[]): { chosen: CardOption[]; right: string[] } | null {
  if (options.length < 2) return null;
  const right = options.filter((o) => o.correct).map((o) => o.text);
  const picked = [...new Set(selected)].sort((a, b) => a - b).flatMap((i) => (options[i] ? [{ text: options[i].text, correct: options[i].correct }] : []));
  return { chosen: cardOutcome(options, selected) === "right" ? [] : picked, right };
}

const known = (raw: string | null | undefined): AiHelpLang | null => {
  const base = (raw ?? "").toLowerCase().split("-")[0];
  return (AI_HELP_LANGS as readonly string[]).includes(base) ? (base as AiHelpLang) : null;
};

/** The learner's own language: the first known source that is not the app language (sources in the order of the spec). */
export function learnerLang(sources: ReadonlyArray<string | null | undefined>, uiLang: AiHelpLang): AiHelpLang | null {
  return sources.map(known).find((l) => l !== null && l !== uiLang) ?? null;
}

/** The one language chip: into the learner's language, and from there back to the app language. */
export function chipLang(uiLang: AiHelpLang, own: AiHelpLang | null, thread: AiHelpLang): AiHelpLang | null {
  return thread === uiLang ? own : uiLang;
}

export type FollowUpKind = Extract<AiHelpKind, "simpler" | "memory" | "examiner">;
/** One memory aid per language is enough; the other two can be asked again. */
export function followUpKinds(turns: ReadonlyArray<{ kind: AiHelpKind; lang: AiHelpLang }>, lang: AiHelpLang): FollowUpKind[] {
  const all: FollowUpKind[] = ["simpler", "memory", "examiner"];
  return all.filter((kind) => kind !== "memory" || !turns.some((t) => t.kind === "memory" && t.lang === lang));
}

/** The tab for a learner without Pro, once it is known whether a stored text exists. */
export function panelParts(way: Exclude<AiHelpWay, "chat">, stored: boolean): { confirm: boolean; honest: boolean; offer: "sheet" | "plans" | null } {
  return {
    confirm: way === "confirm",
    honest: !stored,
    offer: way === "credits" ? "sheet" : way === "none" && !stored ? "plans" : null,
  };
}

/** The language an answer is really written in: Arabic is told by its script (German terms stay Latin), the rest by what was asked. */
export function answerLang(text: string, asked: AiHelpLang, uiLang: AiHelpLang): AiHelpLang {
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  const arabic = (text.match(/[؀-ۿ]/gu) ?? []).length;
  if (letters > 0 && arabic / letters > 0.3) return "ar";
  return asked === "ar" ? uiLang : asked;
}
export const answerDir = (lang: AiHelpLang): "rtl" | "ltr" => (lang === "ar" ? "rtl" : "ltr");

/** POST /api/mentor/chat refuses a longer chosen text (guard.ts), so the sheet then goes without it. */
const SHEET_SELECTED_MAX = 300;
export function sheetSelected(selected: readonly string[]): string | undefined {
  const joined = selected.join("; ");
  return joined && joined.length <= SHEET_SELECTED_MAX ? joined : undefined;
}
