/** Shared by /api/user/mistakes and the open "Meine Fehler" pool (UX-PRA-55/56). */
export const MISTAKES_PAGE = 20;
export const MISTAKE_STATES = ["open", "corrected", "all"] as const;
export type MistakeState = (typeof MISTAKE_STATES)[number];

/** True when get_mistake_rows does not exist yet (a23 changeset unapplied). */
export function isMissingRuleError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || error.code === "42883" || /get_mistake_rows/.test(error.message ?? "");
}

/** The review reads every open mistake in pages of the function's own cap. */
export const OPEN_MISTAKE_PAGE = 200;
export const OPEN_MISTAKE_MAX_PAGES = 10;
export const OPEN_MISTAKE_CHUNK = 200;
export type OpenMistakeRow = { question_id: number; is_active: boolean | null; last_wrong_at?: string | null };

/** Oldest last miss first, then the lower question id (stable). */
export function sortOldestFirst<T extends OpenMistakeRow>(rows: T[]): T[] {
  const at = (r: T) => {
    const t = r.last_wrong_at ? Date.parse(r.last_wrong_at) : 0;
    return Number.isFinite(t) ? t : 0;
  };
  return [...rows].sort((a, b) => at(a) - at(b) || Number(a.question_id) - Number(b.question_id));
}
