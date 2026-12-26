/**
 * The quiet line that names the mock exam after ten saved answers (a-mock-door-1227).
 * Client side: what the quiz page does with the server's answer. Who may see it is
 * decided in decide.ts; the page never opens the line from its own count. Pure.
 */
export const MOCK_DOOR_ANSWERS = 10;

export type MockDoorPlace = "open_practice" | "round_end";

export const MOCK_DOOR_SHOWN_EVENT = "mock_door_shown";
export const MOCK_DOOR_OPEN_EVENT = "mock_door_open";
export const MOCK_DOOR_CLOSE_EVENT = "mock_door_close";

/** GET /api/mock-door. off = switch, account or bank; done = opened or closed before. */
export type MockDoorAnswer =
  | { state: "off" }
  | { state: "done" }
  | { state: "count"; saved: number }
  | { state: "offer"; shown: MockDoorPlace[] };

export interface DoorState {
  phase: "unknown" | "count" | "offer" | "over";
  /** Saved answers at the last read. */
  saved: number | null;
  /** Answers given since that read was asked for, saved or not. */
  since: number;
  shown: MockDoorPlace[];
}

export const INITIAL_DOOR: DoorState = { phase: "unknown", saved: null, since: 0, shown: [] };

export function answered(s: DoorState): DoorState {
  return { ...s, since: s.since + 1 };
}

/** Ask the server again: only after a saved answer, and only when ten can be reached. */
export function shouldAsk(s: DoorState, answerSaved: boolean): boolean {
  if (!answerSaved || s.phase === "over" || s.phase === "offer") return false;
  return s.saved === null || s.saved + s.since >= MOCK_DOOR_ANSWERS;
}

/** `asked` = the answers (`since`) the read already covers. A failed read (null) changes nothing. */
export function received(s: DoorState, answer: MockDoorAnswer | null, asked: number): DoorState {
  if (!answer || s.phase === "over") return s;
  const since = Math.max(0, s.since - asked);
  if (answer.state === "count") return { ...s, phase: "count", saved: answer.saved, since };
  if (answer.state === "offer") return { ...s, phase: "offer", since, shown: answer.shown };
  return { ...s, phase: "over" };
}

export function dismissed(s: DoorState): DoorState {
  return { ...s, phase: "over" };
}

/**
 * Never two notices: an older notice wins, and the line waits for the next question.
 * `question` counts the questions of this visit, `heldFor` is the one a notice stood on.
 */
export function doorVisible(a: { phase: DoorState["phase"]; noticeOpen: boolean; heldFor: number | null; question: number }): boolean {
  return a.phase === "offer" && !a.noticeOpen && a.heldFor !== a.question;
}

export function parseMockDoorAnswer(body: unknown): MockDoorAnswer | null {
  const b = body as { state?: unknown; saved?: unknown; shown?: unknown } | null;
  if (b?.state === "off" || b?.state === "done") return { state: b.state };
  if (b?.state === "count" && typeof b.saved === "number") return { state: "count", saved: b.saved };
  if (b?.state === "offer") return { state: "offer", shown: (Array.isArray(b.shown) ? b.shown : []).filter((p): p is MockDoorPlace => p === "open_practice" || p === "round_end") };
  return null;
}
