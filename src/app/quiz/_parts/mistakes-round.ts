/** How a round over a fixed pool (open mistakes, saved questions) ends, and what a mistakes round says when it opens empty. Pure. */
import { t, type Lang } from "@/lib/i18n";
import { MISTAKES_NEXT_AT_HEADER, MISTAKES_WAITING_HEADER } from "@/lib/mistakes";
import type { PracticeMode } from "@/lib/study-session";

/**
 * A round over a fixed pool can outrun it: a builder round of 20 with seven open
 * mistakes or seven saved questions, or a counted one that is no longer served.
 * Once no further question exists the round is finished, not broken. A failed
 * load or a paywall never sets poolEmpty.
 */
export function poolRoundOver(input: { mode: PracticeMode; filter?: string; answered: number; poolEmpty: boolean }): boolean {
  return (input.mode === "wrong" || input.filter === "flagged") && input.answered > 0 && input.poolEmpty;
}

/**
 * The line for a mistakes round without a single question, or null when another
 * text applies: a filter may have hidden the mistakes (serverEmpty is false
 * then), or this session already showed some.
 */
export function emptyMistakesKey(input: { mode: PracticeMode; serverEmpty: boolean; seen: number; topics: number }): "a23_mis_none" | "a23_mis_none_open" | null {
  if (input.mode !== "wrong" || !input.serverEmpty || input.seen > 0) return null;
  return input.topics > 0 ? "a23_mis_none" : "a23_mis_none_open";
}

/** Set on an empty answer when every open mistake of the selection waits for its second day. */
export interface MistakesWaiting { count: number; nextAt: string }

export function readMistakesWaiting(headers: Pick<Headers, "get">): MistakesWaiting | null {
  const count = Number(headers.get(MISTAKES_WAITING_HEADER));
  const nextAt = headers.get(MISTAKES_NEXT_AT_HEADER);
  return Number.isInteger(count) && count > 0 && nextAt && Number.isFinite(Date.parse(nextAt)) ? { count, nextAt } : null;
}

/** The result card's count. A round without a fixed length (target null) names no total the learner never saw. */
export function roundCountLine(answered: number, target: number | null, lang: Lang): string {
  if (target !== null) return t("result_round_count", lang).replace("{n}", String(answered)).replace("{total}", String(target));
  return answered === 1 ? t("result_round_count_one", lang) : t("result_round_count_open", lang).replace("{n}", String(answered));
}
