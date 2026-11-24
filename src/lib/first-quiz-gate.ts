/**
 * a-first-quiz-fix-1124: hold the Home onboarding while a brand new email sign-up has a first
 * quiz under 60 s old and no answer yet. Client only: a localStorage record written at sign-up,
 * "no answer" derived from the saved quiz trail. Every failure path returns false (today's behaviour).
 */
export const FIRST_QUIZ_HOLD_MS = 60_000;
const KEY_PREFIX = 'medpruef_first_quiz:';
const TRAIL_PREFIX = 'medpruef-quiz-v4:';
const MAX_RECORD_AGE_MS = 24 * 60 * 60 * 1000;

export interface GateStorage {
  length: number;
  key(i: number): string | null;
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export function firstQuizHoldFlagOn(): boolean {
  return process.env.NEXT_PUBLIC_FIRST_QUIZ_HOLD === 'true';
}

function defaultStorage(): GateStorage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

export function armFirstQuiz(userId: string | undefined | null, now: number = Date.now(), storage: GateStorage | null = defaultStorage()): void {
  if (!userId || !storage) return;
  try {
    const key = KEY_PREFIX + userId;
    if (storage.getItem(key)) return;
    storage.setItem(key, JSON.stringify({ armedAt: now }));
  } catch { /* storage blocked: today's behaviour */ }
}

function hasAnsweredTrail(userId: string, storage: GateStorage): boolean {
  const scopePrefix = `${TRAIL_PREFIX}["${userId}",`;
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (!k || !k.startsWith(scopePrefix)) continue;
    try {
      const s = JSON.parse(storage.getItem(k) || 'null') as { answered?: Array<{ revealed?: boolean }> } | null;
      if (s && Array.isArray(s.answered) && s.answered.some((a) => !a.revealed)) return true;
    } catch { /* unreadable trail counts as none */ }
  }
  return false;
}

export function firstQuizHold(
  userId: string | undefined | null,
  now: number = Date.now(),
  storage: GateStorage | null = defaultStorage(),
  flagOn: boolean = firstQuizHoldFlagOn(),
): boolean {
  if (!flagOn || !userId || !storage) return false;
  try {
    const key = KEY_PREFIX + userId;
    const raw = storage.getItem(key);
    if (!raw) return false;
    const armedAt = (JSON.parse(raw) as { armedAt?: unknown })?.armedAt;
    if (typeof armedAt !== 'number' || !Number.isFinite(armedAt)) return false;
    const age = now - armedAt;
    if (age > MAX_RECORD_AGE_MS) { storage.removeItem(key); return false; }
    if (age < 0 || age >= FIRST_QUIZ_HOLD_MS) return false;
    return !hasAnsweredTrail(userId, storage);
  } catch { return false; }
}
