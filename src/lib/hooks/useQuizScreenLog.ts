import { useEffect, useRef } from 'react';
import { getStoredSession } from '@/lib/auth';
import { flushBeacon, trackEvent } from '@/lib/tracker';
import {
  createQuizScreenLogger,
  EMPTY_SETTLE_MS,
  isNewAccount,
  quizScreenOf,
  type QuizScreenLogger,
  type QuizScreenState,
} from '@/lib/quiz-screen-log';

/** quiz_screen and quiz_leave for accounts created in the last 14 days; guests and missing dates emit nothing. */
export function useQuizScreenLog(state: QuizScreenState): void {
  const logger = useRef<QuizScreenLogger | null>(null);
  if (logger.current === null) {
    const created = (getStoredSession()?.user as { created_at?: unknown } | undefined)?.created_at;
    logger.current = isNewAccount(created)
      ? createQuizScreenLogger({ emit: (type, data) => trackEvent(type, data) })
      : { update: () => {}, tick: () => {}, leave: () => {} };
  }
  const screen = quizScreenOf(state);
  useEffect(() => {
    logger.current?.update(screen);
    if (screen !== 'empty') return;
    const timer = setTimeout(() => logger.current?.tick(), EMPTY_SETTLE_MS + 20);
    return () => clearTimeout(timer);
  }, [screen]);
  useEffect(() => {
    // A hard navigation or tab close skips the unmount cleanup: queue the leave on pagehide and flush it
    // ourselves, because the tracker's own pagehide listener was registered first and has already run.
    const onPageHide = () => { logger.current?.leave(); flushBeacon(); };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      logger.current?.leave();
    };
  }, []);
}
