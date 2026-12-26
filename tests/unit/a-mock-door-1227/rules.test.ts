import { describe, expect, it } from "vitest";
import { bankHasMockExam, decideMockDoor, mayOfferMockDoor, type MockDoorInput } from "@/lib/mock-door/decide";
import { INITIAL_DOOR, answered, dismissed, doorVisible, received, shouldAsk } from "@/lib/mock-door/rules";

const input = (over: Partial<MockDoorInput> = {}): MockDoorInput => ({ flagOn: true, audience: "free", bank: "kenntnispruefung", saved: 10, events: [], ...over });

describe("who may see the mock exam line (server rule)", () => {
  it("nine saved answers: no line, ten: the line", () => {
    expect(decideMockDoor(input({ saved: 9 }))).toEqual({ state: "count", saved: 9 });
    expect(decideMockDoor(input({ saved: 10 }))).toEqual({ state: "offer", shown: [] });
  });
  it("never for a payer, a trial or a guest", () => {
    for (const audience of ["pro", "trial", "guest"] as const) {
      expect(mayOfferMockDoor(audience)).toBe(false);
      expect(decideMockDoor(input({ audience }))).toEqual({ state: "off" });
    }
    expect(mayOfferMockDoor("free")).toBe(true);
    expect(mayOfferMockDoor("lapsed")).toBe(true);
  });
  it("only for a bank whose mock exam surely starts", () => {
    expect(bankHasMockExam("kenntnispruefung")).toBe(true);
    expect(bankHasMockExam("kmp_innsbruck")).toBe(true);
    expect(bankHasMockExam("pharma")).toBe(false);
    expect(bankHasMockExam("nope")).toBe(false);
    expect(decideMockDoor(input({ bank: "pharma" }))).toEqual({ state: "off" });
  });
  it("switch off: off", () => {
    expect(decideMockDoor(input({ flagOn: false }))).toEqual({ state: "off" });
  });
  it("opened or closed for this bank: never again; another bank is its own", () => {
    for (const type of ["mock_door_open", "mock_door_close"]) {
      expect(decideMockDoor(input({ events: [{ type, exam: "kenntnispruefung", place: "open_practice" }] }))).toEqual({ state: "done" });
      expect(decideMockDoor(input({ events: [{ type, exam: "kmp_innsbruck", place: "open_practice" }] }))).toEqual({ state: "offer", shown: [] });
    }
  });
  it("shown before is not done: the line stays, and its place is named so it counts once", () => {
    expect(decideMockDoor(input({ events: [{ type: "mock_door_shown", exam: "kenntnispruefung", place: "open_practice" }] }))).toEqual({ state: "offer", shown: ["open_practice"] });
  });
});

describe("what the page does with it", () => {
  const count = (saved: number) => received(INITIAL_DOOR, { state: "count", saved }, 0);
  it("asks again only after a saved answer that can have reached ten", () => {
    let s = count(7);
    s = answered(s); expect(shouldAsk(s, true)).toBe(false);
    s = answered(s); expect(shouldAsk(s, true)).toBe(false);
    s = answered(s);
    expect(shouldAsk(s, false)).toBe(false); // queued offline: not saved
    expect(shouldAsk(s, true)).toBe(true);
  });
  it("never shows from its own count: only the server's answer opens the line", () => {
    let s = count(9);
    for (let i = 0; i < 5; i++) s = answered(s);
    expect(s.phase).toBe("count");
    expect(received(s, { state: "offer", shown: [] }, 5).phase).toBe("offer");
  });
  it("answers given while a read was on its way still count towards the next one", () => {
    let s = answered(answered(answered(count(6)))); // asked after these three, one more came meanwhile
    s = answered(s);
    s = received(s, { state: "count", saved: 8 }, 3);
    expect(s).toMatchObject({ saved: 8, since: 1 });
  });
  it("a count that cannot be read shows nothing and is asked again after the next saved answer", () => {
    const s = received(INITIAL_DOOR, null, 0);
    expect(s.phase).toBe("unknown");
    expect(shouldAsk(answered(s), true)).toBe(true);
  });
  it("a failed read never takes an open line away or opens one", () => {
    const offer = received(INITIAL_DOOR, { state: "offer", shown: [] }, 0);
    expect(received(offer, null, 0).phase).toBe("offer");
    expect(received(count(4), null, 0).phase).toBe("count");
  });
  it("closed stays closed, also when a late offer arrives", () => {
    const s = dismissed(received(INITIAL_DOOR, { state: "offer", shown: [] }, 0));
    expect(s.phase).toBe("over");
    expect(received(s, { state: "offer", shown: [] }, 0).phase).toBe("over");
    expect(shouldAsk(answered(s), true)).toBe(false);
  });
  it("switch absent: over at once, nothing is asked again", () => {
    const s = received(INITIAL_DOOR, { state: "off" }, 0);
    expect(s.phase).toBe("over");
    expect(shouldAsk(answered(s), true)).toBe(false);
  });
});

describe("never two notices", () => {
  const base = { phase: "offer" as const, noticeOpen: false, heldFor: null, question: 4 };
  it("shows with no other notice", () => expect(doorVisible(base)).toBe(true));
  it("waits while an older notice is open (20 questions card, plan prompt)", () => expect(doorVisible({ ...base, noticeOpen: true })).toBe(false));
  it("waits for the next question once a notice stood on this one", () => {
    expect(doorVisible({ ...base, heldFor: 4 })).toBe(false);
    expect(doorVisible({ ...base, heldFor: 4, question: 5 })).toBe(true);
  });
  it("needs an offer", () => {
    for (const phase of ["unknown", "count", "over"] as const) expect(doorVisible({ ...base, phase })).toBe(false);
  });
});
