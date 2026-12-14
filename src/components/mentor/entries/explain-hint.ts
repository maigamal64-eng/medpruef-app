/**
 * a-explain-button-1214 (SPEC R11): the one-time hint under the "Frage erklären" button.
 * State lives in localStorage `medpruef:explain-hint:<userId>` as { state, cards }: no table, no user
 * flag. Shown on at most 3 cards; a tap on the button ("used") or on "Verstanden" ("dismissed") ends
 * it for good, and a fourth card without either retires it. Blocked storage: no hint. Pure and
 * storage-injected so the rules are testable without a DOM.
 */
export type ExplainHintState = "new" | "used" | "dismissed" | "retired";
export interface ExplainHintRecord { state: ExplainHintState; cards: number }
export interface HintStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

export const EXPLAIN_HINT_MAX_CARDS = 3;
const STATES: readonly ExplainHintState[] = ["new", "used", "dismissed", "retired"];
const counted = new Set<string>();

export const explainHintKey = (userId: string) => `medpruef:explain-hint:${userId}`;

function defaultStorage(): HintStorage | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

/** The stored record; a missing or corrupt one reads as new; null only when storage is blocked. */
export function readExplainHint(userId: string, storage: HintStorage | null = defaultStorage()): ExplainHintRecord | null {
  if (!storage) return null;
  let raw: string | null;
  try { raw = storage.getItem(explainHintKey(userId)); } catch { return null; }
  if (!raw) return { state: "new", cards: 0 };
  try {
    const parsed = JSON.parse(raw) as { state?: unknown; cards?: unknown };
    const state = STATES.find((s) => s === parsed.state);
    const cards = typeof parsed.cards === "number" && Number.isFinite(parsed.cards) && parsed.cards >= 0 ? Math.floor(parsed.cards) : 0;
    return state ? { state, cards } : { state: "new", cards: 0 };
  } catch {
    return { state: "new", cards: 0 };
  }
}

function write(userId: string, record: ExplainHintRecord, storage: HintStorage | null): void {
  try { storage?.setItem(explainHintKey(userId), JSON.stringify(record)); } catch { /* Storage is optional. */ }
}

/**
 * A card with the stem button is on screen. Returns whether the hint shows on it and counts the
 * card (once per question per session). The caller has already checked the flag, the button and
 * the card's own instant hint.
 */
export function hintOnCard(userId: string, questionId: number, storage: HintStorage | null = defaultStorage()): { show: boolean } {
  if (!userId) return { show: false };
  const record = readExplainHint(userId, storage);
  if (!record || record.state !== "new") return { show: false };
  const key = `${userId}:${questionId}`;
  if (counted.has(key)) return { show: record.cards <= EXPLAIN_HINT_MAX_CARDS };
  if (record.cards >= EXPLAIN_HINT_MAX_CARDS) {
    write(userId, { state: "retired", cards: record.cards }, storage);
    return { show: false };
  }
  counted.add(key);
  write(userId, { state: "new", cards: record.cards + 1 }, storage);
  return { show: true };
}

/** One tap on the button ("used") or on "Verstanden" ("dismissed"): never again. */
export function markExplainHint(userId: string, state: "used" | "dismissed", storage: HintStorage | null = defaultStorage()): void {
  if (!userId) return;
  const record = readExplainHint(userId, storage);
  write(userId, { state, cards: record?.cards ?? 0 }, storage);
}

/** Test seam: forget which cards this session already counted. */
export function resetExplainHintSession(): void { counted.clear(); }
