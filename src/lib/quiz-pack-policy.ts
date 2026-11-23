/**
 * a-pack-fallback-fixes-1123: the decisions around NEXT_PUBLIC_QUIZ_PACK_FALLBACK
 * that depend on whether this device holds a pack for the account and exam.
 * Pure apart from the injected loader. With the flag off every function here
 * returns the pre-flag behaviour (default deadline, no pack move, no answer
 * timeout override).
 */
import { isDeadlineError, QUIZ_FETCH_DEADLINE_MS } from "@/lib/quiz-pack-fallback";
import type { QuizLoadReason } from "@/lib/quiz-load-diagnosis";

/** The /api/answer POST deadline while pack mode is on (a timeout queues the answer under the same request id). */
export const PACK_ANSWER_TIMEOUT_MS = 5_500;
/** How long the first load waits for the stored-pack read before it keeps the default deadline. */
export const PACK_PROBE_WAIT_MS = 250;
/** A cached "has pack" answer is trusted this long, so a pack cleared in-session cannot keep the 5 s deadline all session. */
export const PACK_KNOWN_TTL_MS = 5 * 60_000;

/** The /api/questions deadline: 5 s only with the flag on AND a stored pack, else the default. */
export function questionsDeadlineMs(opts: { flag: boolean; hasStoredPack: boolean; defaultMs: number }): number {
  return opts.flag && opts.hasStoredPack ? QUIZ_FETCH_DEADLINE_MS : opts.defaultMs;
}

/** The /api/answer timeout override while pack mode is on; undefined keeps the mutation default. */
export function answerTimeoutMs(opts: { flag: boolean; packMode: boolean }): number | undefined {
  return opts.flag && opts.packMode ? PACK_ANSWER_TIMEOUT_MS : undefined;
}

/**
 * A timeout, or a plain network failure with the device online, may move to the pack.
 * Only an error thrown by the /api/questions fetch itself counts (fetchThrew): one from
 * building the query or handling the response never moves.
 */
export function failureMovesToPack(err: unknown, reason: QuizLoadReason, fetchThrew = true): "timeout" | "network" | null {
  if (!fetchThrew) return null;
  if (isDeadlineError(err)) return "timeout";
  return reason === "network" ? "network" : null;
}

/** Per session cache of "does this device hold a pack for this account and exam". */
export function createStoredPackCache(
  load: (userId: string, exam: string) => Promise<boolean>,
  now: () => number = Date.now,
) {
  const known = new Map<string, boolean>();
  const trueAt = new Map<string, number>();
  const lookup = (k: string): boolean | undefined => {
    const v = known.get(k);
    if (v === true && now() - (trueAt.get(k) ?? 0) >= PACK_KNOWN_TTL_MS) {
      known.delete(k);
      trueAt.delete(k);
      return undefined;
    }
    return v;
  };
  const pending = new Map<string, Promise<boolean>>();
  const key = (userId: string, exam: string) => `${userId}|${exam}`;
  return {
    /** Start the read once; later calls reuse it. A failed read counts as no pack. */
    prefetch(userId: string, exam: string): Promise<boolean> {
      const k = key(userId, exam);
      const hit = lookup(k);
      if (hit !== undefined) return Promise.resolve(hit);
      let p = pending.get(k);
      if (!p) {
        p = load(userId, exam).catch(() => false).then((v) => { known.set(k, v); if (v) trueAt.set(k, now()); pending.delete(k); return v; });
        pending.set(k, p);
      }
      return p;
    },
    /** Known answer now, else wait at most waitMs, else false (default deadline: never slows the first load). */
    async get(userId: string, exam: string, waitMs = PACK_PROBE_WAIT_MS): Promise<boolean> {
      const hit = lookup(key(userId, exam));
      if (hit !== undefined) return hit;
      const p = this.prefetch(userId, exam);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([p, new Promise<boolean>((r) => { timer = setTimeout(() => r(false), waitMs); })]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    },
    /** A pack was downloaded or cleared. */
    forget(): void { known.clear(); trueAt.clear(); pending.clear(); },
  };
}
