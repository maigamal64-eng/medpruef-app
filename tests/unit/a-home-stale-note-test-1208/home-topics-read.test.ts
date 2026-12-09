import { describe, expect, it, vi } from 'vitest';
import { createRequestSequence, DataResponseError } from '@/lib/async-data';
import { runHomeTopicsRead, topicsFailureReason } from '@/lib/home-topics-read';
import type { HomeTopic } from '@/lib/home-topics-request';

const A: HomeTopic[] = [{ topic: 'Alpha', count: 10 }];
const B: HomeTopic[] = [{ topic: 'Beta', count: 20 }];
const json = (v: unknown) => new Response(JSON.stringify(v));
const netFail = (): never => { throw new TypeError('Load failed'); };

/** Mirrors the Home page: state flags, the shown-bank ref and one request sequence across reads. */
function home() {
  const state = { topics: [] as HomeTopic[], exam: null as string | null, error: false, stale: false, loading: true };
  const shownFor = { current: null as string | null };
  const seq = createRequestSequence();
  const track = vi.fn();
  const read = (src: string, fetcher: typeof fetch, cached: HomeTopic[] | null = null) => runHomeTopicsRead({
    src, cached, fetcher, request: seq.begin(), shownFor, online: () => true, track, retryDelayMs: 0,
    set: {
      topics: v => { state.topics = v; }, exam: v => { state.exam = v; },
      error: v => { state.error = v; }, stale: v => { state.stale = v; }, loading: v => { state.loading = v; },
    },
    writeCache: () => {},
  });
  return { state, track, read, shownFor };
}

describe('a-home-stale-note-test-1208 Home topics-load states', () => {
  it('1. fails on every attempt with no earlier data: error Alert, no stale note', async () => {
    const h = home();
    await h.read('pharma', async () => netFail());
    expect(h.state).toMatchObject({ error: true, stale: false, topics: [], loading: false });
    expect(h.track).toHaveBeenCalledOnce();
  });

  it('2. fails after an earlier good read: stale note, no Alert, earlier topics stay', async () => {
    const h = home();
    await h.read('pharma', async () => json(A));
    expect(h.state).toMatchObject({ error: false, stale: false, topics: A });
    await h.read('pharma', async () => netFail());
    expect(h.state).toMatchObject({ error: false, stale: true, topics: A, exam: 'pharma' });
    expect(h.track).toHaveBeenCalledWith('home_load_failed', expect.objectContaining({ stale: true, attempts: 2 }));
  });

  it('2b. a cached list painted at once counts as shown data', async () => {
    const h = home();
    await h.read('pharma', async () => netFail(), A);
    expect(h.state).toMatchObject({ error: false, stale: true, topics: A });
  });

  it('3. a retry that succeeds on the second attempt: no Alert, no note, no event', async () => {
    const h = home();
    let calls = 0;
    await h.read('pharma', async () => { if (++calls === 1) return netFail(); return json(A); });
    expect(calls).toBe(2);
    expect(h.state).toMatchObject({ error: false, stale: false, topics: A, loading: false });
    expect(h.track).not.toHaveBeenCalled();
  });

  it('3b. home_load_failed fires once, only after the last attempt, with attempts 2', async () => {
    const h = home();
    let seen = 0;
    await h.read('pharma', async () => { seen++; expect(h.track).not.toHaveBeenCalled(); return netFail(); });
    expect(seen).toBe(2);
    expect(h.track).toHaveBeenCalledOnce();
    expect(h.track).toHaveBeenCalledWith('home_load_failed', { region: 'topics', reason: 'network', examSource: 'pharma', attempts: 2, stale: false });
  });

  it('4. a bank switch resets the flags: failing bank A, then a good bank B shows neither', async () => {
    const h = home();
    await h.read('pharma', async () => json(A));
    await h.read('pharma', async () => netFail());
    expect(h.state.stale).toBe(true);
    await h.read('kenntnispruefung', async () => json(B));
    expect(h.state).toMatchObject({ error: false, stale: false, topics: B, exam: 'kenntnispruefung' });
  });

  it('4b. a good read after an error clears the error', async () => {
    const h = home();
    await h.read('pharma', async () => netFail());
    expect(h.state.error).toBe(true);
    await h.read('pharma', async () => json(A));
    expect(h.state).toMatchObject({ error: false, stale: false, topics: A });
  });

  it('4c. the flags clear when the next read starts, before it resolves (account switch)', async () => {
    const h = home();
    await h.read('pharma', async () => netFail());
    expect(h.state.error).toBe(true);
    let during: { error: boolean; stale: boolean } | null = null;
    await h.read('pharma', async () => { during = { error: h.state.error, stale: h.state.stale }; return json(B); });
    expect(during).toEqual({ error: false, stale: false });
  });

  it('4d. another bank with no list of its own shows the Alert, not the note', async () => {
    const h = home();
    await h.read('pharma', async () => json(A));
    await h.read('kenntnispruefung', async () => netFail());
    expect(h.state).toMatchObject({ error: true, stale: false });
  });

  it('5. a non-JSON 200 is not retried and not treated as a success', async () => {
    const h = home();
    const fetcher = vi.fn(async () => new Response('<html>portal</html>'));
    await h.read('pharma', fetcher);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(h.state).toMatchObject({ error: true, stale: false, topics: [] });
    expect(h.track).toHaveBeenCalledWith('home_load_failed', expect.objectContaining({ reason: 'malformed', attempts: 1 }));
  });

  it('a superseded read changes no state and sends no event', async () => {
    const h = home();
    const first = h.read('pharma', async () => netFail());
    await h.read('pharma', async () => json(A));
    await first;
    expect(h.state).toMatchObject({ error: false, stale: false, topics: A });
    expect(h.track).not.toHaveBeenCalled();
  });
});

describe('topicsFailureReason', () => {
  it.each([
    [new TypeError('x'), false, 'offline'],
    [new TypeError('x'), true, 'network'],
    [new DOMException('t', 'TimeoutError'), true, 'timeout'],
    [new SyntaxError('x'), true, 'malformed'],
    [new DataResponseError(502), true, 'malformed'],
    [new DataResponseError(500), true, 'server'],
  ] as const)('%s online=%s -> %s', (failure, online, reason) => {
    expect(topicsFailureReason(failure, online)).toBe(reason);
  });
});
