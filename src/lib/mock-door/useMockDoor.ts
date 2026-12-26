"use client";

/**
 * Client side of the mock exam line (a-mock-door-1227). Asks GET /api/mock-door once when
 * a quiz starts and again after a saved answer that can have reached ten. Nothing waits for
 * it: a slow, failed or refused read means no line.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { authFetch } from "@/lib/authFetch";
import { safeStorage } from "@/lib/safe-storage";
import { trackEvent } from "@/lib/tracker";
import {
  INITIAL_DOOR,
  MOCK_DOOR_CLOSE_EVENT,
  MOCK_DOOR_OPEN_EVENT,
  MOCK_DOOR_SHOWN_EVENT,
  answered,
  dismissed,
  parseMockDoorAnswer,
  received,
  shouldAsk,
  type DoorState,
  type MockDoorPlace,
} from "./rules";

export const mockDoorKey = (userId: string, bank: string) => `medpruef_mock_door:${userId}:${bank}`;

export interface MockDoor {
  phase: DoorState["phase"];
  /** Places already counted as shown for this learner and bank. */
  shown: MockDoorPlace[];
  /** After every graded answer; `saved` only when the server confirmed it. */
  noteAnswer: (saved: boolean) => void;
  onShown: (place: MockDoorPlace) => void;
  onOpen: (place: MockDoorPlace) => void;
  onClose: (place: MockDoorPlace) => void;
}

export function useMockDoor({ enabled, userId, bank }: { enabled: boolean; userId: string; bank: string }): MockDoor {
  const [state, setState] = useState<DoorState>(INITIAL_DOOR);
  const live = useRef<DoorState>(INITIAL_DOOR);
  const run = useRef(0);
  const set = useCallback((next: DoorState) => { live.current = next; setState(next); }, []);

  const ask = useCallback(() => {
    const token = ++run.current;
    const covered = live.current.since;
    authFetch(`/api/mock-door?${new URLSearchParams({ bank })}`, { skipAuthRedirect: true, timeoutMs: 8_000 })
      .then(async (r) => (r.ok ? parseMockDoorAnswer(await r.json().catch(() => null)) : null))
      .catch(() => null)
      .then((answer) => { if (token === run.current) set(received(live.current, answer, covered)); });
  }, [bank, set]);

  useEffect(() => {
    run.current += 1;
    set(INITIAL_DOOR);
    if (!enabled || !userId || !bank) return;
    let done = false;
    try { done = safeStorage.getItem(mockDoorKey(userId, bank)) !== null; } catch { /* the server knows */ }
    if (done) set(dismissed(INITIAL_DOOR));
    else ask();
    return () => { run.current += 1; };
  }, [enabled, userId, bank, ask, set]);

  const noteAnswer = useCallback((saved: boolean) => {
    if (!enabled) return;
    set(answered(live.current));
    if (shouldAsk(live.current, saved)) ask();
  }, [enabled, ask, set]);

  const finish = useCallback((event: typeof MOCK_DOOR_OPEN_EVENT | typeof MOCK_DOOR_CLOSE_EVENT, place: MockDoorPlace) => {
    try { safeStorage.setItem(mockDoorKey(userId, bank), new Date().toISOString()); } catch { /* the event holds it */ }
    trackEvent(event, { place, exam: bank });
    set(dismissed(live.current));
  }, [userId, bank, set]);

  const onShown = useCallback((place: MockDoorPlace) => {
    if (live.current.shown.includes(place)) return;
    trackEvent(MOCK_DOOR_SHOWN_EVENT, { place, exam: bank });
    set({ ...live.current, shown: [...live.current.shown, place] });
  }, [bank, set]);
  const onOpen = useCallback((place: MockDoorPlace) => finish(MOCK_DOOR_OPEN_EVENT, place), [finish]);
  const onClose = useCallback((place: MockDoorPlace) => finish(MOCK_DOOR_CLOSE_EVENT, place), [finish]);

  return { phase: state.phase, shown: state.shown, noteAnswer, onShown, onOpen, onClose };
}
