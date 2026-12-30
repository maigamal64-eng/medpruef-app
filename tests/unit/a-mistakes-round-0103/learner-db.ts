/**
 * An in-memory database behind the real supabase-js client: the learner's answers are the only
 * input. get_mistake_rows follows the SQL rule (20261222090000), answer_history honours the
 * filters, the order and the 1,000 row limit of the API.
 */
import { createClient } from "@supabase/supabase-js";

export const USER = "11111111-1111-4111-8111-111111111111";
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export type Answer = { user_id: string; question_id: number; is_correct: boolean; created_at: string };
type Question = { id: number; topic: string; exam_type: string; is_active: boolean; question: string; answer: string; tags: string[]; choices: unknown };
export type RuleRow = { question_id: number; topic: string; is_active: boolean; wrong_count: number; last_wrong_at: string; corrected_at: string | null; is_open: boolean; open_total: number; corrected_total: number };

export const db = {
  now: Date.parse("2027-01-02T08:00:00Z"),
  answers: [] as Answer[],
  questions: [] as Question[],
  urls: [] as URL[],
  bodies: [] as Record<string, unknown>[],
  /** Table or function that answers with an error. */
  fail: "",
  /** Fails only from this offset on. */
  failFrom: 0,
  /** The reads of the waiting count that take `slowMs` each: the answers to chosen questions, or which of those are active. A request given up on ends at once. */
  slow: "" as "" | "answer_history" | "questions",
  slowMs: 8_000,
};

export function reset() {
  Object.assign(db, { answers: [], questions: [], urls: [], bodies: [], fail: "", failFrom: 0, slow: "" });
}
export function addQuestion(id: number, extra: Partial<Question> = {}) {
  db.questions.push({ id, topic: "Chirurgie", exam_type: "kenntnispruefung", is_active: true, question: `Frage ${id}`, answer: "A", tags: [], choices: [{ text: "A", correct: true }, { text: "B", correct: false }], ...extra });
}
export function answered(id: number, hoursAgo: number, ok: boolean, user = USER) {
  db.answers.push({ user_id: user, question_id: id, is_correct: ok, created_at: new Date(db.now - hoursAgo * HOUR).toISOString() });
}
/** An active question whose last miss is `wrong` hours ago, followed by right answers. */
export function mistake(id: number, wrong: number, right: number[] = [], extra: Partial<Question> = {}) {
  addQuestion(id, extra);
  answered(id, wrong, false);
  for (const hours of right) answered(id, hours, true);
}

/** The SQL rule, line by line. */
export function ruleRows(p: { p_user_id: string; p_exam_types: string[] | null; p_topics: string[] | null; p_state: string; p_offset: number; p_limit: number }): RuleRow[] {
  const all = db.questions
    .filter((q) => (!p.p_exam_types || p.p_exam_types.includes(q.exam_type)) && (!p.p_topics || p.p_topics.includes(q.topic)))
    .flatMap((q) => {
      const mine = db.answers.filter((a) => a.user_id === p.p_user_id && a.question_id === q.id);
      const misses = mine.filter((a) => !a.is_correct).map((a) => a.created_at).sort();
      if (misses.length === 0) return [];
      const last = misses[misses.length - 1];
      const since = mine.filter((a) => a.is_correct && a.created_at > last).map((a) => a.created_at).sort();
      const corrected = since.find((at) => Date.parse(at) >= Date.parse(since[0]) + DAY) ?? null;
      return [{ question_id: q.id, topic: q.topic, is_active: q.is_active, wrong_count: misses.length, last_wrong_at: last, corrected_at: corrected, is_open: corrected === null }];
    });
  const open_total = all.filter((r) => r.is_open).length;
  return all
    .map((r) => ({ ...r, open_total, corrected_total: all.length - open_total }))
    .filter((r) => p.p_state === "all" || r.is_open === (p.p_state === "open"))
    .sort((a, b) => (a.last_wrong_at < b.last_wrong_at ? 1 : a.last_wrong_at > b.last_wrong_at ? -1 : b.question_id - a.question_id))
    .slice(p.p_offset, p.p_offset + Math.min(p.p_limit, 200));
}

function matches(row: Record<string, unknown>, column: string, condition: string): boolean {
  const value = row[column];
  const [op, ...rest] = condition.split(".");
  const wanted = rest.join(".");
  const list = () => wanted.replace(/^[({]|[)}]$/g, "").split(",").map((v) => v.replace(/^"|"$/g, ""));
  if (op === "not") return !matches(row, column, wanted);
  if (op === "eq") return String(value) === wanted;
  if (op === "gte") return Date.parse(String(value)) >= Date.parse(wanted);
  if (op === "in") return list().includes(String(value));
  if (op === "is") return wanted === "null" ? value === null || value === undefined : String(value) === wanted;
  if (op === "ov") return list().some((v) => (value as string[]).includes(v));
  if (op === "cs") return list().every((v) => (value as string[]).includes(v));
  throw new Error(`Unsupported filter ${column}=${condition}`);
}

const answerAfter = (ms: number, signal?: AbortSignal | null) => new Promise<void>((done, stop) => {
  const timer = setTimeout(done, ms);
  signal?.addEventListener("abort", () => { clearTimeout(timer); stop(signal.reason); });
});

async function rest(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  // Given up on already: the client tries again at once, but nothing leaves it.
  if (init?.signal?.aborted) throw init.signal.reason;
  db.urls.push(url);
  const table = url.pathname.split("/").pop()!;
  const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
  const offset = Number(body.p_offset ?? url.searchParams.get("offset") ?? 0);
  if (table === db.fail && offset >= db.failFrom) return Response.json({ message: "canceling statement due to statement timeout", code: "57014" }, { status: 500 });
  if (db.fail === "questions-in-scope" && table === "questions" && url.searchParams.has("is_active")) return Response.json({ message: "canceling statement due to statement timeout", code: "57014" }, { status: 500 });
  if (table === db.slow && url.searchParams.has(table === "questions" ? "is_active" : "question_id")) await answerAfter(db.slowMs, init?.signal);
  if (table === "get_mistake_rows") {
    db.bodies.push(body);
    return Response.json(ruleRows(body as Parameters<typeof ruleRows>[0]));
  }
  if (table === "users") return Response.json([{ id: USER, tier: "pro", role: "user", tier_expires_at: null }]);
  let rows = (table === "questions" ? db.questions : table === "answer_history" ? db.answers : []) as Record<string, unknown>[];
  for (const [key, condition] of url.searchParams) {
    if (["select", "order", "limit", "offset", "or"].includes(key)) continue;
    rows = rows.filter((row) => matches(row, key, condition));
  }
  const order = url.searchParams.get("order") ?? "";
  if (order.startsWith("created_at.")) {
    const way = order.startsWith("created_at.asc") ? 1 : -1;
    rows = [...rows].sort((a, b) => (String(a.created_at) < String(b.created_at) ? -way : way));
  }
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 1000), 1000);
  return Response.json(rows.slice(offset, offset + limit));
}

export const client = () => createClient("https://db.test", "key", { auth: { persistSession: false }, global: { fetch: rest } });
export const readsOf = (table: string) => db.urls.filter((u) => u.pathname.endsWith(`/${table}`));
