/** A mistakes round of 20 with seven open mistakes ends as a finished round and an empty one says why. */
import { describe, expect, it } from "vitest";
import { emptyMistakesKey, poolRoundOver, roundCountLine } from "@/app/quiz/_parts/mistakes-round";

describe("mistakes round", () => {
  it("is over once the pool is empty after at least one answer", () => {
    expect(poolRoundOver({ mode: "wrong", answered: 7, poolEmpty: true })).toBe(true);
    // A failed load (pool state unknown), an empty start and other modes never finish the round.
    expect(poolRoundOver({ mode: "wrong", answered: 7, poolEmpty: false })).toBe(false);
    expect(poolRoundOver({ mode: "wrong", answered: 0, poolEmpty: true })).toBe(false);
    expect(poolRoundOver({ mode: "review", answered: 7, poolEmpty: true })).toBe(false);
  });
  it("names no total for a round that never had one", () => {
    // 27 open mistakes with a daily goal of 20 read "27 von 20 Fragen bearbeitet".
    expect(roundCountLine(27, null, "de")).toBe("27 Fragen bearbeitet");
    expect(roundCountLine(1, null, "de")).toBe("1 Frage bearbeitet");
    expect(roundCountLine(1, null, "en")).toBe("1 question answered");
    expect(roundCountLine(7, 10, "de")).toBe("7 von 10 Fragen bearbeitet");
    expect(roundCountLine(7, 10, "en")).toBe("7 of 10 questions answered");
  });
  it("a saved-questions round of 20 with seven saved questions ends the same way", () => {
    expect(poolRoundOver({ mode: "all", filter: "flagged", answered: 7, poolEmpty: true })).toBe(true);
    expect(poolRoundOver({ mode: "all", filter: "flagged", answered: 7, poolEmpty: false })).toBe(false);
    expect(poolRoundOver({ mode: "all", filter: "all", answered: 7, poolEmpty: true })).toBe(false);
  });
  it("claims 'all corrected' only for an unfiltered selection the server answered with nothing", () => {
    const empty = { mode: "wrong", serverEmpty: true, seen: 0, topics: 0 } as const;
    expect(emptyMistakesKey(empty)).toBe("a23_mis_none_open");
    expect(emptyMistakesKey({ ...empty, topics: 2 })).toBe("a23_mis_none");
    expect(emptyMistakesKey({ ...empty, serverEmpty: false })).toBeNull();
    expect(emptyMistakesKey({ ...empty, seen: 3 })).toBeNull();
    expect(emptyMistakesKey({ ...empty, mode: "unseen" })).toBeNull();
  });
});
