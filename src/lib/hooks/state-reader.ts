/**
 * Reads a state that a save elsewhere on the page can move while the read is
 * on its way (a-rel-0102-fix: both reminder cards after a news answer). One
 * request at a time: a read that was overtaken by a save is followed by a new
 * one, so the last answer always began after the last save. A failed read
 * changes nothing: what is shown stays.
 */
export interface StateReader {
  /** Reads now, or joins the read on its way. */
  read(): Promise<void>;
  /** Something else was saved that moves this state: reads after it, also when a read is on its way. */
  again(): Promise<void>;
  /** The card's own save is done and shown: a read on its way may have looked before it, so its answer is not shown and it reads again. */
  saved(): void;
}

/** authFetch stops waiting for headers only; an answer whose body never ends would block every later read. */
const ASK_LIMIT_MS = 10_000;
const orNothing = <T>(asked: Promise<T | undefined>) => new Promise<T | undefined>((done) => {
  const timer = setTimeout(() => done(undefined), ASK_LIMIT_MS);
  asked.catch(() => undefined).then((state) => { clearTimeout(timer); done(state); });
});

/** `ask`: undefined a rejection or no answer in time = nothing learned. `show`: `current` is false when something was saved since the read began. */
export function stateReader<T>(ask: () => Promise<T | undefined>, show: (state: T, current: boolean) => void): StateReader {
  let running: Promise<void> | null = null;
  let changes = 0;
  let ownSaves = 0;
  const run = async () => {
    try {
      let began: number;
      do {
        began = changes;
        const own = ownSaves;
        const state = await orNothing(ask());
        if (state !== undefined && own === ownSaves) show(state, began === changes);
      } while (began !== changes);
    } finally { running = null; }
  };
  const read = () => (running ??= run());
  return {
    read,
    again: () => { changes++; return read(); },
    saved: () => { ownSaves++; if (running) changes++; },
  };
}
