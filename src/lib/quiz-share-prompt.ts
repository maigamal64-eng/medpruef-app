/**
 * The one-time invite after a good practice round (QuizSharePrompt on /quiz):
 * when it counts as shown. The event and the device flag belong to the moment
 * it is on screen; before a-first-paint-1229 an account outside the invite
 * programme was counted, and flagged for good, without ever seeing it.
 */
export const SHARE_PROMPT_KEY = "medpruef_quiz_share_shown_v1";

type Store = Pick<Storage, "getItem" | "setItem">;

export function sharePromptSeen(store: Store): boolean {
  try { return store.getItem(SHARE_PROMPT_KEY) === "1"; } catch { return false; }
}

export function sharePromptOnScreen(s: { mounted: boolean; visible: boolean; dismissed: boolean; eligible: boolean }): boolean {
  return s.mounted && s.visible && !s.dismissed && s.eligible;
}

/** Counts and flags once per device; blocked storage never stops the event. */
export function recordSharePrompt(onScreen: boolean, store: Store, track: () => void): void {
  if (!onScreen || sharePromptSeen(store)) return;
  try { store.setItem(SHARE_PROMPT_KEY, "1"); } catch { /* storage blocked or full */ }
  try { track(); } catch { /* non-critical */ }
}
