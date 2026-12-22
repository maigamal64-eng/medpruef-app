/**
 * Open-answer self-grade (a-open-answer-fix-1123, behind
 * OPEN_ANSWER_SELF_GRADE_ENABLED). A question without choices has no key to
 * grade against, so after "Antwort anzeigen" the learner says whether they knew
 * it. The tap is recorded through /api/answer like any quiz answer: isCorrect
 * from the tap, userAnswer "self:known" or "self:unknown". A reveal with no
 * tap is never sent (27 Sep decision). Pure apart from the injected deps.
 */
import { t, type Lang } from "@/lib/i18n";
import type { Audience } from "@/lib/entitlements";
import { isBehindFreeWall } from "@/lib/free-wall";

export const SELF_GRADE_KNOWN = "self:known";
export const SELF_GRADE_UNKNOWN = "self:unknown";

export function selfGradeAnswer(known: boolean): string {
  return known ? SELF_GRADE_KNOWN : SELF_GRADE_UNKNOWN;
}

/** Readable text for a stored self-grade (history), null for any other answer. */
export function selfGradeLabel(userAnswer: string | null | undefined, lang: Lang): string | null {
  if (userAnswer === SELF_GRADE_KNOWN) return t("a_open_self_hist_known", lang);
  if (userAnswer === SELF_GRADE_UNKNOWN) return t("a_open_self_hist_unknown", lang);
  return null;
}

/**
 * One requestId per card across self-grade retries (MED-2), like handleAnswer's
 * pendingAnswer: a retap after a lost response replays the same id, so the RPC
 * answers a duplicate instead of writing a second row. The holder is reset when
 * the card changes.
 */
export function selfGradeRequestId(
  holder: { current: { questionId: number; id: string } | null },
  questionId: number,
  mint: () => string = () => crypto.randomUUID(),
): string {
  if (!holder.current || holder.current.questionId !== questionId) holder.current = { questionId, id: mint() };
  return holder.current.id;
}

/**
 * MED-1: with the self-grade offered, "Antwort angesehen. Kein Versuch gewertet." holds only
 * until the tap. After a saved grade the strip goes away; a queued or pending state keeps it
 * (those lines say something the learner still needs). Flag off (not offered): unchanged.
 */
export function hideUnscoredStrip(a: { isOpenAnswer: boolean; selfGradeOffered: boolean; selfGradeDone: boolean; queued: boolean; pending: boolean }): boolean {
  return a.isOpenAnswer && a.selfGradeOffered && a.selfGradeDone && !a.queued && !a.pending;
}

/** The strip line of a revealed open answer: with the buttons offered, nothing is saved until the tap. */
export function unscoredStripKey(offered: boolean): "a_open_self_pending" | "practice_unscored" {
  return offered ? "a_open_self_pending" : "practice_unscored";
}

/**
 * May the card say "this card counts toward your free questions"? Only without Pro, and only
 * for a card that was not graded before: the free limit counts distinct questions, so a second
 * grade does not count again. Unseen mode serves no card with a stored answer (after a topic reset
 * it can bring back one that still counts); the other modes and a linked question can, and the
 * browser cannot tell, so the line stays away there.
 */
export function selfGradeUsesFreeQuestion(a: { audience: Audience; mode: string; linkedQuestionId: string | null; questionId: number }): boolean {
  return isBehindFreeWall(a.audience) && a.mode === "unseen" && a.linkedQuestionId !== String(a.questionId);
}

export interface SelfGradeArgs {
  userId: string | null | undefined;
  requestId: string;
  questionId: number;
  known: boolean;
  timeSpentMs: number;
  /** Fingerprint of the key as delivered; an open-answer question has no options. */
  keyFingerprint: string;
}

export interface SelfGradeDeps {
  online: boolean;
  post: (body: Record<string, unknown>) => Promise<{ status: number; ok: boolean; json: () => Promise<unknown> }>;
  queue: (row: { id: string; userId: string; questionId: number; userAnswer: string; isCorrect: boolean; timeSpentMs: number; keyFingerprint: string }) => Promise<unknown>;
  isRetryable: (status: number | null) => boolean;
}

export type SelfGradeOutcome =
  | { state: "saved"; xp: number; gamification: Record<string, unknown> | null; review: { intervalDays?: number } | null }
  /** authExpired is set only on a 401: the grade waits on the device for a new sign-in. */
  | { state: "queued"; serverQueued: boolean; authExpired?: true }
  | { state: "paywall"; limit?: number }
  | { state: "refused" }
  | { state: "failed" };

/** The exact /api/answer body of a normal answer, with the self-grade answer text. */
export function selfGradeBody(a: SelfGradeArgs): Record<string, unknown> {
  return {
    userId: a.userId,
    requestId: a.requestId,
    questionId: a.questionId,
    isCorrect: a.known,
    userAnswer: selfGradeAnswer(a.known),
    timeSpentMs: a.timeSpentMs,
    keyFingerprint: a.keyFingerprint,
  };
}

export async function submitSelfGrade(a: SelfGradeArgs, deps: SelfGradeDeps): Promise<SelfGradeOutcome> {
  const row = a.userId
    ? { id: a.requestId, userId: a.userId, questionId: a.questionId, userAnswer: selfGradeAnswer(a.known), isCorrect: a.known, timeSpentMs: a.timeSpentMs, keyFingerprint: a.keyFingerprint }
    : null;
  const queue = async (serverQueued: boolean, authExpired = false): Promise<SelfGradeOutcome> => {
    if (!row) return { state: "failed" };
    try { await deps.queue(row); return { state: "queued", serverQueued, ...(authExpired ? { authExpired: true as const } : {}) }; } catch { return { state: "failed" }; }
  };
  if (!deps.online) return queue(false);
  let res: Awaited<ReturnType<SelfGradeDeps["post"]>>;
  try {
    res = await deps.post(selfGradeBody(a));
  } catch {
    return deps.isRetryable(null) ? queue(true) : { state: "failed" };
  }
  if (res.status === 402) {
    const rejection = (await res.json().catch(() => ({}))) as { limit?: unknown };
    return { state: "paywall", limit: typeof rejection?.limit === "number" ? rejection.limit : undefined };
  }
  if (res.status === 404 || res.status === 409) return { state: "refused" };
  if (res.status === 401 || res.status >= 500) return queue(res.status >= 500, res.status === 401);
  if (!res.ok) return { state: "failed" };
  const data = (await res.json().catch(() => null)) as { saved?: boolean; xp?: number; gamification?: Record<string, unknown> | null; review?: { intervalDays?: number } | null } | null;
  if (data?.saved !== true) return { state: "failed" };
  return { state: "saved", xp: typeof data.xp === "number" ? data.xp : 0, gamification: data.gamification ?? null, review: data.review ?? null };
}
