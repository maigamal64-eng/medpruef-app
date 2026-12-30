/**
 * Which open mistakes wait for their second day. get_mistake_rows counts a question as corrected
 * after two right answers since the last miss, the second at least 1 day after the FIRST one. Until
 * then another right answer changes nothing, so a round leaves the question out. Server only.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { MISTAKE_SESSION_CAP, OPEN_MISTAKE_MAX_PAGES, OPEN_MISTAKE_PAGE, type MistakeRound, type OpenMistakeRow } from "@/lib/mistakes";

type Db = SupabaseClient;

/** The interval of the SQL rule, not a calendar day. */
export const MISTAKE_WAIT_MS = 24 * 60 * 60 * 1000;
const READ_PAGE = 1000;
const READ_MAX_PAGES = 5;
/** The round goes on without these reads, so they never hold the learner up for the full database deadline. */
const READ_TIMEOUT_MS = 3_000;

/** Question id to the times of its recent right answers, oldest first. */
export type RecentRight = ReadonlyMap<number, readonly number[]>;

/**
 * The learner's right answers of the last two days (index idx_ah_user: user_id, created_at).
 * Two days are enough to know the first one since the miss: a waiting question has all of them in
 * the last day, and an open question with a right answer in the last day cannot have an older one
 * than two days, because that pair would have corrected it.
 */
export async function readRecentRight(sb: Db, userId: string, now: number): Promise<{ right: RecentRight; error: { message: string } | null }> {
  const right = new Map<number, number[]>();
  const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
  const since = new Date(now - 2 * MISTAKE_WAIT_MS).toISOString();
  for (let page = 0; page < READ_MAX_PAGES; page++) {
    const { data, error } = await sb
      .from("answer_history")
      .select("question_id, created_at")
      .eq("user_id", userId)
      .eq("is_correct", true)
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(page * READ_PAGE, (page + 1) * READ_PAGE - 1)
      .abortSignal(signal);
    if (error) return { right: new Map(), error };
    const rows = (data ?? []) as { question_id: number; created_at: string }[];
    for (const row of rows) {
      const id = Number(row.question_id);
      right.set(id, [...(right.get(id) ?? []), Date.parse(row.created_at)]);
    }
    if (rows.length < READ_PAGE) return { right, error: null };
  }
  return { right: new Map(), error: new Error("recent right answers cap reached") };
}

/** When the next right answer counts, or null when it counts already (the question is ready). */
export function waitingUntil(row: OpenMistakeRow, right: RecentRight, now: number): number | null {
  const missedAt = row.last_wrong_at ? Date.parse(row.last_wrong_at) : Number.NaN;
  const first = right.get(Number(row.question_id))?.find((at) => at > missedAt);
  if (first === undefined) return null;
  const until = first + MISTAKE_WAIT_MS;
  return until > now ? until : null;
}

type ReadError = { code?: string; message?: string };
const ID_CHUNK = 100;

/**
 * The questions that wait, without the open list. Two days do not tell an open question from a corrected
 * one, so this reads every answer to the questions answered right in the last day (index
 * answer_history_user_question_id_idx) and which of them are active in the chosen bank and topic.
 * One time limit for all of it, and a page limit for each group of questions: past either, the count is unknown.
 */
async function readWaiting(sb: Db, userId: string, scope: { examTypes: string[] | null; topic: string | null }, recent: RecentRight, now: number): Promise<{ waits: number[]; error: ReadError | null }> {
  const candidates = [...recent].filter(([, times]) => times[times.length - 1] > now - MISTAKE_WAIT_MS).map(([id]) => id);
  const waits: number[] = [];
  const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
  for (let from = 0; from < candidates.length; from += ID_CHUNK) {
    const ids = candidates.slice(from, from + ID_CHUNK);
    let active = sb.from("questions").select("id").in("id", ids).eq("is_active", true);
    if (scope.examTypes) active = active.in("exam_type", scope.examTypes);
    if (scope.topic) active = active.eq("topic", scope.topic);
    const { data, error } = await active.abortSignal(signal);
    if (error) return { waits: [], error };
    const inScope = ((data ?? []) as { id: number }[]).map((row) => Number(row.id));
    if (inScope.length === 0) continue;
    const right = new Map<number, number[]>();
    const lastMiss = new Map<number, string>();
    for (let page = 0; ; page++) {
      if (page === READ_MAX_PAGES) return { waits: [], error: new Error("waiting answers cap reached") };
      const answers = await sb
        .from("answer_history")
        .select("question_id, is_correct, created_at")
        .eq("user_id", userId)
        .in("question_id", inScope)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(page * READ_PAGE, (page + 1) * READ_PAGE - 1)
        .abortSignal(signal);
      if (answers.error) return { waits: [], error: answers.error };
      const rows = (answers.data ?? []) as { question_id: number; is_correct: boolean | null; created_at: string }[];
      for (const row of rows) {
        const id = Number(row.question_id);
        if (row.is_correct) right.set(id, [...(right.get(id) ?? []), Date.parse(row.created_at)]);
        else if (row.is_correct === false) lastMiss.set(id, row.created_at);
      }
      if (rows.length < READ_PAGE) break;
    }
    for (const [id, last_wrong_at] of lastMiss) {
      const until = waitingUntil({ question_id: id, is_active: true, last_wrong_at }, right, now);
      if (until !== null) waits.push(until);
    }
  }
  return { waits, error: null };
}

/**
 * What the next round holds. The rule function works through the whole answer history on every call, so a long
 * list is read only until a full round of ready questions is known; the waiting ones are then counted on their own.
 */
export async function readMistakeRound(
  sb: Db,
  input: { userId: string; examTypes: string[] | null; topic: string | null; right: RecentRight; now: number },
  firstPage: OpenMistakeRow[],
  readPage: (offset: number, limit: number) => PromiseLike<{ data: OpenMistakeRow[] | null; error: ReadError | null }>,
): Promise<{ round: MistakeRound | null; error: ReadError | null }> {
  const ready = new Set<number>();
  // By id: an answer saved between two reads moves the rows by one.
  const waits = new Map<number, number>();
  let page = firstPage;
  for (let n = 1; ; n++) {
    for (const row of page) {
      if (row.is_active !== true) continue;
      const until = waitingUntil(row, input.right, input.now);
      if (until === null) ready.add(Number(row.question_id));
      else waits.set(Number(row.question_id), until);
    }
    if (page.length < OPEN_MISTAKE_PAGE) return { round: roundOf(ready, [...waits.values()]), error: null };
    if (ready.size >= MISTAKE_SESSION_CAP || n >= OPEN_MISTAKE_MAX_PAGES) break;
    const next = await readPage(n * OPEN_MISTAKE_PAGE, OPEN_MISTAKE_PAGE);
    if (next.error) return { round: null, error: next.error };
    page = next.data ?? [];
  }
  const rest = await readWaiting(sb, input.userId, input, input.right, input.now);
  return { round: roundOf(ready, rest.waits), error: rest.error };
}

function roundOf(ready: Set<number>, waits: number[]): MistakeRound {
  return { ready: [...ready], waiting: waits.length, nextAt: waits.length > 0 ? new Date(Math.min(...waits)).toISOString() : null };
}
