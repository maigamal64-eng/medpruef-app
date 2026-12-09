import { DataResponseError } from './async-data';
import { loadHomeTopicsWithRetry, HomeTopicsFailure, type HomeTopic } from './home-topics-request';

export type TopicsFailureReason = 'offline' | 'timeout' | 'malformed' | 'server' | 'network';

/** Map the final failure of a topics read to the reason the home_load_failed event carries. */
export function topicsFailureReason(failure: unknown, online: boolean): TopicsFailureReason {
  if (!online) return 'offline';
  if (failure instanceof DOMException && failure.name === 'TimeoutError') return 'timeout';
  if (failure instanceof DataResponseError) return failure.status === 502 ? 'malformed' : 'server';
  return failure instanceof SyntaxError ? 'malformed' : 'network';
}

export interface TopicsReadDeps<S extends string = string> {
  src: S;
  /** Last list stored for this account and bank, painted at once. */
  cached: HomeTopic[] | null;
  fetcher: typeof fetch;
  request: { signal: AbortSignal; current: () => boolean };
  /** Bank whose list is on screen now; updated here. */
  shownFor: { current: S | null };
  online: () => boolean;
  set: {
    topics: (topics: HomeTopic[]) => void; exam: (src: S) => void;
    error: (value: boolean) => void; stale: (value: boolean) => void; loading: (value: boolean) => void;
  };
  writeCache: (topics: HomeTopic[]) => void;
  track: (event: 'home_load_failed', data: Record<string, unknown>) => void;
  retryDelayMs?: number;
}

/**
 * One topics read for the Home page: paints the cached list, resets the failure
 * flags, loads with one retry, then picks the final state. A failure with a list
 * of this bank on screen is a quiet stale note; with none it is the error Alert.
 */
export async function runHomeTopicsRead<S extends string>(d: TopicsReadDeps<S>): Promise<void> {
  d.set.loading(true);
  // A new attempt starts clean: a flag from another bank or an earlier failure must not outlive it.
  d.set.error(false); d.set.stale(false);
  if (d.cached && d.request.current()) { d.set.topics(d.cached); d.set.exam(d.src); d.shownFor.current = d.src; }
  try {
    const { topics } = await loadHomeTopicsWithRetry(d.src, d.fetcher, d.request.signal, d.retryDelayMs);
    if (d.request.current()) {
      d.set.topics(topics); d.set.exam(d.src); d.set.error(false); d.set.stale(false); d.shownFor.current = d.src;
      d.writeCache(topics);
    }
  } catch (outcome) {
    if (d.request.current()) {
      const failure = outcome instanceof HomeTopicsFailure ? outcome.cause : outcome;
      const attempts = outcome instanceof HomeTopicsFailure ? outcome.attempts : 1;
      const listShown = d.shownFor.current === d.src;
      if (listShown) d.set.stale(true); else d.set.error(true);
      d.track('home_load_failed', { region: 'topics', reason: topicsFailureReason(failure, d.online()), examSource: d.src, attempts, stale: listShown });
    }
  } finally { if (d.request.current()) d.set.loading(false); }
}
