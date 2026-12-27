/**
 * Browser memory of the Home lines (a-home-lines-1224): what was hidden and
 * what was counted, per account and per line, so hiding g1 never hides h1.
 * The callers pass safeStorage and safeSessionStorage, which fall back to page
 * memory when the browser blocks storage. Pure.
 */
import type { HomeLineId } from "./rules";

export const HOME_LINE_HIDE_MS = 7 * 86_400_000;
export const HOME_LINE_HIDDEN_PREFIX = "medpruef_home_line_dismissed_v1:";
const SHOWN_PREFIX = "medpruef_home_line_shown_v1:";

type Store = { getItem: (key: string) => string | null; setItem: (key: string, value: string) => unknown };

export function hideHomeLine(store: Store, userId: string, line: HomeLineId, nowMs: number): void {
  store.setItem(`${HOME_LINE_HIDDEN_PREFIX}${userId}:${line}`, String(nowMs + HOME_LINE_HIDE_MS));
}

export function isHomeLineHidden(store: Store, userId: string, line: HomeLineId, nowMs: number): boolean {
  return Number(store.getItem(`${HOME_LINE_HIDDEN_PREFIX}${userId}:${line}`)) > nowMs;
}

/** True the first time this account sees this line in this browser session. */
export function countHomeLineOnce(session: Store, userId: string, line: HomeLineId): boolean {
  const key = `${SHOWN_PREFIX}${userId}:${line}`;
  if (session.getItem(key)) return false;
  session.setItem(key, "1");
  return true;
}
