import { describe, expect, it } from 'vitest';
import { isAllowedEvent, sanitizeEventData } from '@/lib/analytics-events';
import { createQuizScreenLogger, isNewAccount, quizScreenOf, type QuizScreenState } from '@/lib/quiz-screen-log';

const base: QuizScreenState = { quizFinished: false, resumeGate: 'cleared', resumeOffer: null, loading: false, question: null, loadError: false };
const DAY = 24 * 60 * 60 * 1000;

describe('quizScreenOf', () => {
  it('maps each screen', () => {
    expect(quizScreenOf({ ...base, resumeGate: 'offered', resumeOffer: {} })).toBe('resume_offer');
    expect(quizScreenOf({ ...base, loading: true })).toBe('skeleton');
    expect(quizScreenOf({ ...base, resumeGate: 'checking' })).toBe('skeleton');
    expect(quizScreenOf({ ...base, question: {} })).toBe('question');
    expect(quizScreenOf({ ...base, loadError: true })).toBe('error');
    expect(quizScreenOf(base)).toBe('empty');
  });
  it('finished emits nothing', () => {
    expect(quizScreenOf({ ...base, quizFinished: true, question: {} })).toBeNull();
  });
});

describe('createQuizScreenLogger', () => {
  const make = () => {
    let t = 1000;
    const events: Array<[string, { screen: string; ms: number }]> = [];
    const logger = createQuizScreenLogger({ emit: (type, data) => events.push([type, data]), now: () => t });
    return { logger, events, tick: (ms: number) => { t += ms; } };
  };
  it('skeleton, skeleton, question emits two quiz_screen', () => {
    const { logger, events, tick } = make();
    logger.update('skeleton'); tick(800); logger.update('skeleton'); logger.update('question');
    expect(events.map((e) => e[0])).toEqual(['quiz_screen', 'quiz_screen']);
    expect(events[1][1]).toEqual({ screen: 'question', ms: 800 });
  });
  it('resume_offer then question emits two', () => {
    const { logger, events } = make();
    logger.update('resume_offer'); logger.update('question');
    expect(events.map((e) => e[1].screen)).toEqual(['resume_offer', 'question']);
  });
  it('leave emits one quiz_leave with the last screen, then nothing', () => {
    const { logger, events, tick } = make();
    logger.update('skeleton'); tick(1500); logger.update('question'); tick(2000);
    logger.leave(); logger.leave(); logger.update('error');
    const leaves = events.filter((e) => e[0] === 'quiz_leave');
    expect(leaves).toEqual([['quiz_leave', { screen: 'question', ms: 3500 }]]);
    expect(events.filter((e) => e[0] === 'quiz_screen')).toHaveLength(2);
  });
  it('leave without any screen emits nothing; null update emits nothing', () => {
    const { logger, events } = make();
    logger.update(null); logger.leave();
    expect(events).toEqual([]);
  });
  it('a transient empty frame between skeletons is not logged', () => {
    const { logger, events, tick } = make();
    logger.update('skeleton'); tick(12); logger.update('empty'); tick(11); logger.update('skeleton'); tick(300); logger.update('question');
    expect(events.map((e) => e[1].screen)).toEqual(['skeleton', 'question']);
  });
  it('an empty that lasts is logged when it settles, and again as the leave screen', () => {
    const { logger, events, tick } = make();
    logger.update('skeleton'); tick(40); logger.update('empty'); tick(100); logger.tick();
    expect(events.map((e) => e[1].screen)).toEqual(['skeleton']);
    tick(200); logger.tick();
    expect(events.map((e) => e[1].screen)).toEqual(['skeleton', 'empty']);
    expect(events[1][1].ms).toBe(40);
    logger.leave();
    expect(events[2]).toEqual(['quiz_leave', { screen: 'empty', ms: 340 }]);
  });
  it('a leave while an empty is still pending reports the empty', () => {
    const { logger, events, tick } = make();
    logger.update('skeleton'); tick(30); logger.update('empty'); tick(20); logger.leave();
    expect(events.map((e) => [e[0], e[1].screen])).toEqual([['quiz_screen', 'skeleton'], ['quiz_screen', 'empty'], ['quiz_leave', 'empty']]);
  });
  it('ms is never negative', () => {
    let t = 5000;
    const events: Array<{ ms: number }> = [];
    const logger = createQuizScreenLogger({ emit: (_t, d) => events.push(d), now: () => t });
    t = 4000; logger.update('skeleton');
    expect(events[0].ms).toBe(0);
  });
});

describe('isNewAccount (14 day cutoff)', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const ago = (days: number) => new Date(now - days * DAY).toISOString();
  it('13 days emits', () => expect(isNewAccount(ago(13), now)).toBe(true));
  it('a minute old emits', () => expect(isNewAccount(ago(0.0007), now)).toBe(true));
  it('15 days does not', () => expect(isNewAccount(ago(15), now)).toBe(false));
  it('missing, null, empty, garbage emit nothing', () => {
    for (const v of [undefined, null, '', 'not a date', 42, {}]) expect(isNewAccount(v, now)).toBe(false);
  });
  it('a date far in the future emits nothing', () => expect(isNewAccount(ago(-30), now)).toBe(false));
});

describe('allowlist', () => {
  it('allows both events and keeps screen and ms only', () => {
    expect(isAllowedEvent('quiz_screen')).toBe(true);
    expect(isAllowedEvent('quiz_leave')).toBe(true);
    const out = sanitizeEventData('quiz_screen', { screen: 'question', ms: 1200, email: 'x@example.invalid' });
    expect(out.screen).toBe('question');
    expect(out.ms).toBe(1200);
    expect(out).not.toHaveProperty('email');
  });
});
