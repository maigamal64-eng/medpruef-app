/**
 * a-first-quiz-fix-1124: which screen the learner is on inside /quiz, and which one they
 * left from. Pure module, no React. Emitted only for accounts created in the last 14 days
 * (the audience of the first-quiz read), so the added write volume stays tiny.
 */
export type QuizScreen = 'resume_offer' | 'skeleton' | 'question' | 'empty' | 'error';

export interface QuizScreenState {
  quizFinished: boolean;
  resumeGate: 'checking' | 'offered' | 'cleared';
  resumeOffer: unknown;
  loading: boolean;
  question: unknown;
  loadError: boolean;
}

/** Same order as the render in quiz/page.tsx. Finished returns null (no event). */
export function quizScreenOf(s: QuizScreenState): QuizScreen | null {
  if (s.quizFinished) return null;
  if (s.resumeGate === 'offered' && s.resumeOffer) return 'resume_offer';
  if (s.loading || s.resumeGate === 'checking') return 'skeleton';
  if (s.question) return 'question';
  if (s.loadError) return 'error';
  return 'empty';
}

export const NEW_ACCOUNT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

/** True only for a parseable creation date no more than 14 days old. Missing or bad date: false. */
export function isNewAccount(createdAt: unknown, now: number = Date.now()): boolean {
  if (typeof createdAt !== 'string') return false;
  const t = Date.parse(createdAt);
  if (!Number.isFinite(t)) return false;
  const age = now - t;
  return age >= -CLOCK_SKEW_MS && age <= NEW_ACCOUNT_WINDOW_MS;
}

/** An `empty` render shorter than this is the frame between the resume gate and the first load, not a screen. */
export const EMPTY_SETTLE_MS = 250;

export interface QuizScreenLogger {
  update: (screen: QuizScreen | null) => void;
  /** Commits a pending `empty` that has lasted long enough (the hook calls it on a timer). */
  tick: () => void;
  leave: () => void;
}

export function createQuizScreenLogger(opts: {
  emit: (type: 'quiz_screen' | 'quiz_leave', data: { screen: QuizScreen; ms: number }) => void;
  now?: () => number;
}): QuizScreenLogger {
  const now = opts.now ?? Date.now;
  const mountedAt = now();
  let last: QuizScreen | null = null;
  let pending: { screen: QuizScreen; at: number } | null = null;
  let left = false;
  const commit = (screen: QuizScreen, at: number) => {
    last = screen;
    opts.emit('quiz_screen', { screen, ms: Math.max(0, Math.round(at - mountedAt)) });
  };
  return {
    update(screen) {
      if (left) return;
      const t = now();
      if (pending) {
        if (screen === pending.screen) return;
        const p = pending;
        pending = null;
        if (t - p.at >= EMPTY_SETTLE_MS && p.screen !== last) commit(p.screen, p.at);
      }
      if (!screen || screen === last) return;
      if (screen === 'empty') { pending = { screen, at: t }; return; }
      commit(screen, t);
    },
    tick() {
      if (left || !pending || now() - pending.at < EMPTY_SETTLE_MS) return;
      const p = pending;
      pending = null;
      if (p.screen !== last) commit(p.screen, p.at);
    },
    leave() {
      if (left) return;
      left = true;
      if (pending && pending.screen !== last) commit(pending.screen, pending.at);
      pending = null;
      if (last) opts.emit('quiz_leave', { screen: last, ms: Math.max(0, Math.round(now() - mountedAt)) });
    },
  };
}
