/**
 * Who may see the mock exam line (a-mock-door-1227). Used by GET /api/mock-door only,
 * so the exam presets stay out of the quiz bundle. Pure.
 */
import { canUse, type Audience } from "@/lib/entitlements";
import { enabledPresetsFor } from "@/lib/exam-presets";
import {
  MOCK_DOOR_ANSWERS,
  MOCK_DOOR_CLOSE_EVENT,
  MOCK_DOOR_OPEN_EVENT,
  MOCK_DOOR_SHOWN_EVENT,
  type MockDoorAnswer,
  type MockDoorPlace,
} from "./rules";

/** Row in `flags`; absent = off. */
export const MOCK_DOOR_FLAG_KEY = "mock_door";

export interface MockDoorEvent {
  type: string;
  exam: string | null;
  place: string | null;
}

export interface MockDoorInput {
  flagOn: boolean;
  audience: Audience;
  bank: string;
  /** Saved answers of the account in this bank (read up to ten). */
  saved: number;
  events: readonly MockDoorEvent[];
}

/** Signed in and without the mock exam today. */
export function mayOfferMockDoor(audience: Audience): boolean {
  return audience !== "guest" && !canUse("mock_exam", audience);
}

/**
 * A mock exam that surely starts: an enabled preset with its own questions. A preset with
 * a tag filter (pharma) depends on a pool the exam page checks live, so it is not promised.
 */
export function bankHasMockExam(bank: string): boolean {
  return enabledPresetsFor(bank).some((p) => p.blueprint.length > 0 && !p.tagFilter);
}

export function decideMockDoor(input: MockDoorInput): MockDoorAnswer {
  if (!input.flagOn || !mayOfferMockDoor(input.audience) || !bankHasMockExam(input.bank)) return { state: "off" };
  const own = input.events.filter((e) => e.exam === input.bank);
  if (own.some((e) => e.type === MOCK_DOOR_OPEN_EVENT || e.type === MOCK_DOOR_CLOSE_EVENT)) return { state: "done" };
  if (input.saved < MOCK_DOOR_ANSWERS) return { state: "count", saved: input.saved };
  const shown = (["open_practice", "round_end"] as const satisfies readonly MockDoorPlace[])
    .filter((place) => own.some((e) => e.type === MOCK_DOOR_SHOWN_EVENT && e.place === place));
  return { state: "offer", shown: [...shown] };
}
