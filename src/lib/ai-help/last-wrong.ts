/**
 * assistant-1225 (SPEC section 5): the learner's last wrong answer, for the first starter of the mentor.
 *
 * Own rows only, the last 14 days, an active question that still has the chosen options and that the
 * learner may read (Pro: any; free: the free access rule). `user_answer` holds the chosen option texts
 * joined with " | " (quiz and self test); it comes back joined with "; ", the form the explain entry,
 * the mentor's question card and the chat request use. Two or three reads; every error propagates.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { filterFreeAccessibleQuestions } from "@/lib/free-access";
import { isBankExam } from "@/lib/mentor/v2/learner-context";
import type { AiHelpLastWrong } from "./contract";
import { matchSelected, questionOptions, type BankOption } from "./question";

export const LAST_WRONG_DAYS = 14;
const HISTORY_ROWS = 20;
export const STEM_MAX = 90;
/** MENTOR_SELECTED_OPTION_MAX of the explain entry (a client file): a longer choice is left out there too. */
const SELECTED_MAX = 300;

/** The first words of a question, at most 90 characters, the cut mark included. */
export function shortStem(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= STEM_MAX) return flat;
  const cut = flat.slice(0, STEM_MAX - 1);
  const space = flat[STEM_MAX - 1] === " " ? cut.length : cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** The option texts of a stored answer, or null when they are not (all) options of the question any more. */
function storedSelection(userAnswer: string, options: readonly BankOption[]): string[] | null {
  const texts = new Set(options.map((o) => o.text));
  const whole = userAnswer.trim();
  // An option whose own text contains " | " is one selected option, not a join (as in history-rules.ts).
  const parts = texts.has(whole) ? [whole] : whole.split(" | ").map((p) => p.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((p) => texts.has(p)) ? parts : null;
}

export async function readLastWrong(db: SupabaseClient, userId: string, paid: boolean, now: Date = new Date()): Promise<AiHelpLastWrong | null> {
  const since = new Date(now.getTime() - LAST_WRONG_DAYS * 86_400_000).toISOString();
  const history = await db.from("answer_history").select("question_id, user_answer")
    .eq("user_id", userId).eq("is_correct", false).gte("created_at", since)
    .order("created_at", { ascending: false }).limit(HISTORY_ROWS);
  if (history.error) throw new Error(`last wrong history read failed: ${history.error.code ?? "unknown"}`);
  const rows = ((history.data ?? []) as Array<{ question_id: number | null; user_answer: string | null }>)
    .filter((r): r is { question_id: number; user_answer: string } => typeof r.question_id === "number" && !!r.user_answer?.trim());
  if (rows.length === 0) return null;

  const bank = await db.from("questions").select("id, question, answer, choices, distractors, exam_type")
    .in("id", [...new Set(rows.map((r) => r.question_id))]).eq("is_active", true);
  if (bank.error) throw new Error(`last wrong question read failed: ${bank.error.code ?? "unknown"}`);
  const byId = new Map(((bank.data ?? []) as Array<{ id: number; question: string | null; answer: string | null; choices: unknown; distractors: unknown; exam_type?: unknown }>).map((q) => [q.id, q]));

  const candidates: AiHelpLastWrong[] = [];
  for (const r of rows) {
    const q = byId.get(r.question_id);
    if (!q?.question?.trim()) continue;
    const options = questionOptions(q);
    const picked = storedSelection(r.user_answer, options);
    // A flashcard stores the key itself with is_correct false: there is no wrong choice to explain.
    if (!picked || matchSelected(picked, options).outcome === "right") continue;
    const selected = picked.join("; ");
    candidates.push({ questionId: q.id, stem: shortStem(q.question), selected: selected.length <= SELECTED_MAX ? selected : null, ...(isBankExam(q.exam_type) ? { exam: q.exam_type } : {}) });
  }
  if (candidates.length === 0 || paid) return candidates[0] ?? null;
  const { allowed } = await filterFreeAccessibleQuestions(db, userId, [...new Set(candidates.map((c) => c.questionId))]);
  return candidates.find((c) => allowed.has(c.questionId)) ?? null;
}
