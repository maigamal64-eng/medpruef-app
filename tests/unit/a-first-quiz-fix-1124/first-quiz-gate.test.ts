import { describe, expect, it } from 'vitest';
import { armFirstQuiz, firstQuizHold, type GateStorage } from '@/lib/first-quiz-gate';
import { readFileSync } from 'node:fs';

function mem(): GateStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get length() { return data.size; },
    key: (i) => Array.from(data.keys())[i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}
const U = '11111111-2222-3333-4444-555555555555';
const trail = (revealed: boolean) => JSON.stringify({ v: 4, savedAt: 1, targetCount: 20, answered: [{ id: 1, correct: true, revealed }] });
const trailKey = `medpruef-quiz-v4:${JSON.stringify([U, 'kenntnispruefung', 'unseen', 20])}`;

describe('firstQuizHold', () => {
  it('true: armed 10 s ago, no trail, flag on', () => {
    const s = mem(); armFirstQuiz(U, 1_000_000, s);
    expect(firstQuizHold(U, 1_010_000, s, true)).toBe(true);
  });
  it('false when the flag is off', () => {
    const s = mem(); armFirstQuiz(U, 1_000_000, s);
    expect(firstQuizHold(U, 1_010_000, s, false)).toBe(false);
  });
  it('false when no record', () => expect(firstQuizHold(U, 1, mem(), true)).toBe(false));
  it('false when armed 61 s ago', () => {
    const s = mem(); armFirstQuiz(U, 1_000_000, s);
    expect(firstQuizHold(U, 1_061_000, s, true)).toBe(false);
  });
  it('false when an answered trail exists, true when the trail is only revealed', () => {
    const s = mem(); armFirstQuiz(U, 1_000_000, s);
    s.setItem(trailKey, trail(true));
    expect(firstQuizHold(U, 1_010_000, s, true)).toBe(true);
    s.setItem(trailKey, trail(false));
    expect(firstQuizHold(U, 1_010_000, s, true)).toBe(false);
  });
  it('false when storage throws or the record is bad JSON', () => {
    const bad: GateStorage = { length: 0, key: () => null, getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
    expect(firstQuizHold(U, 1, bad, true)).toBe(false);
    expect(() => armFirstQuiz(U, 1, bad)).not.toThrow();
    const s = mem(); s.setItem(`medpruef_first_quiz:${U}`, '{oops');
    expect(firstQuizHold(U, 1, s, true)).toBe(false);
  });
  it('false on a negative age (clock set back)', () => {
    const s = mem(); armFirstQuiz(U, 2_000_000, s);
    expect(firstQuizHold(U, 1_000_000, s, true)).toBe(false);
  });
  it('removes a record older than one day', () => {
    const s = mem(); armFirstQuiz(U, 0, s);
    expect(firstQuizHold(U, 25 * 3600 * 1000, s, true)).toBe(false);
    expect(s.data.size).toBe(0);
  });
  it('another user on the same device is not held by this record', () => {
    const s = mem(); armFirstQuiz(U, 1_000_000, s);
    expect(firstQuizHold('other', 1_010_000, s, true)).toBe(false);
  });
});

describe('armFirstQuiz', () => {
  it('never overwrites, writes nothing without a user id', () => {
    const s = mem(); armFirstQuiz(U, 1000, s); armFirstQuiz(U, 9000, s);
    expect(JSON.parse(s.getItem(`medpruef_first_quiz:${U}`)!)).toEqual({ armedAt: 1000 });
    const e = mem(); armFirstQuiz(undefined, 1, e); armFirstQuiz('', 1, e);
    expect(e.data.size).toBe(0);
  });
  it('is called only in the email register branch of finishSignIn', () => {
    const src = readFileSync('src/app/login/page.tsx', 'utf8');
    expect(src.match(/armFirstQuiz\(/g)).toHaveLength(1);
    const i = src.indexOf('armFirstQuiz(');
    const branch = src.lastIndexOf('if (kind === "register" && !data.existing) {', i);
    expect(branch).toBeGreaterThan(src.indexOf('const finishSignIn'));
    expect(i).toBeLessThan(src.indexOf('// The referral claim never blocks', branch));
    expect(src.indexOf('setSessionToken(data.sessionToken)')).toBeLessThan(i);
  });
});
