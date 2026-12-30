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
export type OpenMistakeRow = { question_id: number; is_active: boolean | null; last_wrong_at?: string | null; open_total?: number | string | null };

/** Oldest last miss first, then the lower question id (stable). */
export function sortOldestFirst<T extends OpenMistakeRow>(rows: T[]): T[] {
  const at = (r: T) => {
    const t = r.last_wrong_at ? Date.parse(r.last_wrong_at) : 0;
    return Number.isFinite(t) ? t : 0;
  };
  return [...rows].sort((a, b) => at(a) - at(b) || Number(a.question_id) - Number(b.question_id));
}

/** Most questions of one mistakes round. */
export const MISTAKE_SESSION_CAP = 200;

/**
 * What a round over the open mistakes holds: the ready ids (all of them, or at least MISTAKE_SESSION_CAP on a long
 * list), how many questions wait for their second day and when the next one counts.
 */
export interface MistakeRound { ready: number[]; waiting: number; nextAt: string | null }

/** An empty open=1 answer whose questions only wait: how many, and when the next one counts (ISO time). */
export const MISTAKES_WAITING_HEADER = "x-mistakes-waiting";
export const MISTAKES_NEXT_AT_HEADER = "x-mistakes-next-at";

type Page = { data: OpenMistakeRow[] | null; error: { code?: string; message?: string } | null };

/**
 * The learner's open mistakes, oldest miss first. get_mistake_rows sorts newest first behind its own 200 row cap
 * and works through the whole answer history on every call, and the quiz asks for one question at a time. So with
 * more than one page the oldest rows are read from the end of the list, only until `wanted` usable ones are found.
 * `everything` reads all pages (a later filter may drop any of them).
 */
export async function readOldestOpenMistakes(
  readPage: (offset: number, limit: number) => PromiseLike<Page>,
  options: { wanted: number; usable: (row: OpenMistakeRow) => boolean; everything?: boolean },
): Promise<{ rows: OpenMistakeRow[]; error: Page["error"]; capped: boolean }> {
  const first = await readPage(0, OPEN_MISTAKE_PAGE);
  if (first.error) return { rows: [], error: first.error, capped: false };
  const newest = first.data ?? [];
  // An answer saved between two reads moves the rows by one: never the same question twice.
  const once = (rows: OpenMistakeRow[]) => [...new Map(rows.map((row) => [Number(row.question_id), row])).values()];
  const done = (rows: OpenMistakeRow[], capped = false) => ({ rows: sortOldestFirst(once(rows).filter(options.usable)), error: null, capped });
  if (newest.length < OPEN_MISTAKE_PAGE) return done(newest);

  const total = Number(newest[0].open_total);
  if (options.everything || !Number.isFinite(total)) {
    let rows = newest;
    for (let page = 1; page < OPEN_MISTAKE_MAX_PAGES; page++) {
      const next = await readPage(page * OPEN_MISTAKE_PAGE, OPEN_MISTAKE_PAGE);
      if (next.error) return { rows: [], error: next.error, capped: false };
      rows = rows.concat(next.data ?? []);
      if ((next.data ?? []).length < OPEN_MISTAKE_PAGE) return done(rows);
    }
    return done(rows, true);
  }

  let oldest: OpenMistakeRow[] = [];
  let end = total;
  for (let page = 1; page < OPEN_MISTAKE_MAX_PAGES && end > OPEN_MISTAKE_PAGE; page++) {
    const start = Math.max(OPEN_MISTAKE_PAGE, end - OPEN_MISTAKE_PAGE);
    const next = await readPage(start, end - start);
    if (next.error) return { rows: [], error: next.error, capped: false };
    oldest = oldest.concat(next.data ?? []);
    if (oldest.filter(options.usable).length >= options.wanted) return done(oldest);
    end = start;
  }
  return done(oldest.concat(newest), end > OPEN_MISTAKE_PAGE);
}
