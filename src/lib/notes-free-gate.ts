/**
 * Free-tier gate for PUBLIC team notes (a-notes-free-gate-1217, review
 * a-free-bulk-read-review-1217 H1).
 *
 * A public note built from an AI explanation carries `source_ref.question_id`.
 * That explanation is locked for a free caller outside the free allowance, so
 * the four public-note reads (explore, explore/facets, for-question, [id])
 * must not hand it out either. The rule is the one in src/lib/free-access.ts,
 * reused here and never re-implemented:
 *
 *   a non-paid caller sees a public note only if its question id is empty OR
 *   that question is readable for them; the owner always sees their own notes.
 *
 * Fails CLOSED: a question id that is present but not a positive integer is
 * never readable, and a failed free-access read throws (the routes answer
 * 503/500), it never opens the read.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { filterFreeAccessibleQuestions } from "@/lib/free-access";

/** Ids per `questions` lookup: keeps the PostgREST URL short. */
const LOOKUP_CHUNK = 300;

const MAX_QUESTION_ID = 2147483647;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The question a note is built from.
 *   { kind: "none" }    no question linked: source_ref or its question_id absent or null (always visible)
 *   { kind: "id" }      a valid question id
 *   { kind: "invalid" } linked but unreadable as an id (never visible to a free caller)
 */
export type NoteQuestionRef =
  | { kind: "none" }
  | { kind: "id"; id: number }
  | { kind: "invalid" };

export function noteQuestionRef(sourceRef: unknown): NoteQuestionRef {
  if (!sourceRef || typeof sourceRef !== "object") return { kind: "none" };
  const raw = (sourceRef as Record<string, unknown>).question_id;
  if (raw === null || raw === undefined) return { kind: "none" };
  // Strict on purpose: the list routes filter in SQL on the text of the field,
  // where an empty or padded string is neither null nor an id in the list, so
  // it stays hidden from a free caller here too (all four routes agree).
  const n = typeof raw === "number" ? raw : typeof raw === "string" && /^\d{1,12}$/.test(raw) ? Number(raw) : NaN;
  // questions.id is int4: a larger number can never be a question, and handing
  // it to `.in("id", ...)` makes Postgres reject the whole lookup (one such note
  // would 500 Explore for every free caller), so it reads as invalid.
  if (Number.isInteger(n) && n > 0 && n <= MAX_QUESTION_ID) return { kind: "id", id: n };
  return { kind: "invalid" };
}

/** Of the referenced question ids, the ones this FREE caller may read. Throws like filterFreeAccessibleQuestions. */
export async function readableQuestionIds(
  sb: SupabaseClient,
  userId: string,
  questionIds: Iterable<number>,
): Promise<Set<number>> {
  const ids = Array.from(new Set(questionIds));
  const readable = new Set<number>();
  for (let i = 0; i < ids.length; i += LOOKUP_CHUNK) {
    const r = await filterFreeAccessibleQuestions(sb, userId, ids.slice(i, i + LOOKUP_CHUNK));
    r.allowed.forEach((id) => readable.add(id));
  }
  return readable;
}

/** May a FREE caller see this note row (owner, no question, or a readable question)? */
export function freeCallerMaySee(
  note: { user_id?: unknown; source_ref?: unknown },
  userId: string,
  readable: Set<number>,
): boolean {
  if (note.user_id === userId) return true;
  const ref = noteQuestionRef(note.source_ref);
  if (ref.kind === "none") return true;
  if (ref.kind === "invalid") return false;
  return readable.has(ref.id);
}

/**
 * PostgREST `or=(...)` expression that keeps, for a FREE caller, public notes
 * with no linked question, notes on a readable question and the caller's own
 * notes. `readable` is already limited to ids the caller may read.
 */
export function freeNotesOrFilter(userId: string, readable: Iterable<number>): string {
  const parts = ["source_ref->>question_id.is.null"];
  const ids = Array.from(readable).filter((n) => Number.isInteger(n) && n > 0 && n <= MAX_QUESTION_ID);
  if (ids.length > 0) parts.push(`source_ref->>question_id.in.(${ids.join(",")})`);
  if (UUID_RE.test(userId)) parts.push(`user_id.eq.${userId}`);
  return parts.join(",");
}

/**
 * Question ids referenced by public+active notes (the only ids a list filter
 * needs a readability answer for). `base` selects the public active set.
 */
export async function referencedPublicQuestionIds(sb: SupabaseClient): Promise<Set<number>> {
  const { data, error } = await sb
    .from("notes")
    .select("source_ref")
    .eq("visibility", "public")
    .eq("is_active", true)
    .not("source_ref->>question_id", "is", null)
    .order("id")
    .limit(5000);
  if (error) throw error;
  const out = new Set<number>();
  for (const row of (data ?? []) as Array<{ source_ref: unknown }>) {
    const ref = noteQuestionRef(row.source_ref);
    if (ref.kind === "id") out.add(ref.id);
  }
  return out;
}

/**
 * source_ref of a CLONED note (a-trial-read-limit-1217): only the question link
 * survives, so the clone stays under the free gate above and cannot be
 * republished as a no-question note. null when the source had none.
 */
export function cloneSourceRef(sourceRef: unknown): { question_id: unknown } | null {
  if (!sourceRef || typeof sourceRef !== "object") return null;
  const raw = (sourceRef as Record<string, unknown>).question_id;
  return raw === null || raw === undefined ? null : { question_id: raw };
}
