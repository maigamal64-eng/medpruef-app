/**
 * assistant-1225 (SPEC 3.1): the answered card and the quiz footer live in different trees. The card
 * publishes what the door needs (its question, the outcome, whether the explanation was opened) and how
 * to open it; the door reads it and taps. One card at a time. No React, no storage, no window event.
 */
import type { AiHelpOutcome, AiHelpWay } from "@/lib/ai-help/contract";

export interface CardHelp {
  questionId: number;
  outcome: AiHelpOutcome;
  /** The way the explanation was opened on this card, null before. */
  opened: AiHelpWay | null;
  open: () => void;
}

let current: CardHelp | null = null;
const listeners = new Set<() => void>();
const tell = () => { for (const l of [...listeners]) l(); };

/** Returns the clean up; it removes only its own card (the next card may already be there). */
export function publishCardHelp(card: CardHelp): () => void {
  current = card;
  tell();
  return () => { if (current === card) { current = null; tell(); } };
}
export const readCardHelp = (): CardHelp | null => current;
export function subscribeCardHelp(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** The door's tap; ignored when the card on the screen is another question. */
export function openCardHelp(questionId: number): void {
  if (current?.questionId === questionId) current.open();
}
