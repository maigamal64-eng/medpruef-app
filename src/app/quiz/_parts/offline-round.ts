/** A round that loses its connection between two questions. */
import { useEffect, useRef } from "react";

export type PackPick<Q> = { question: Q } | { error: string | null };

/**
 * Offline, a pack without a further question means "not on this device", never
 * "all questions done": a pick without its own reason gets the offline line.
 */
export function offlinePick<Q>(pick: PackPick<Q>, offlineLine: string): PackPick<Q> {
  return "question" in pick || pick.error ? pick : { error: offlineLine };
}

export interface RoundLoadState {
  isOffline: boolean;
  hasQuestion: boolean;
  loading: boolean;
  loadError: boolean;
  finished: boolean;
}

/**
 * Back online after a load that failed: load the next question once, without a
 * tap. "wait" remembers the offline phase (also while a load that started in it
 * is still running); a second failure waits for the learner or the next outage.
 */
export function onlineReloadStep(input: RoundLoadState & { wasOffline: boolean }): "idle" | "wait" | "reload" {
  if (input.isOffline) return "wait";
  if (!input.wasOffline || input.hasQuestion || input.finished) return "idle";
  if (input.loading) return "wait";
  return input.loadError ? "reload" : "idle";
}

/** Calls `reload` when onlineReloadStep says so. */
export function useReloadWhenOnline({ isOffline, hasQuestion, loading, loadError, finished }: RoundLoadState, reload: () => void): void {
  const wasOffline = useRef(false);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    const step = onlineReloadStep({ wasOffline: wasOffline.current, isOffline, hasQuestion, loading, loadError, finished });
    wasOffline.current = step === "wait";
    if (step === "reload") reloadRef.current();
  }, [isOffline, hasQuestion, loading, loadError, finished]);
}
