/** assistant-1225, SPEC 3.7: the events of the card help carry listed words only, never text. */
import { describe, expect, it } from "vitest";
import { isAllowedEvent, sanitizeEventData } from "@/lib/analytics-events";
import { aiHelpMsBucket } from "@/lib/ai-help/contract";

describe("ai help events", () => {
  it("are known and keep their properties", () => {
    const cases: Array<[string, Record<string, string | boolean>]> = [
      ["ai_help_seen", { way: "chat", outcome: "wrong" }],
      ["ai_help_open", { way: "credits", outcome: "partly", from: "door" }],
      ["ai_help_answer", { kind: "why", ms: "3to6s", stored: false }],
      ["ai_help_vote", { kind: "simpler", vote: "yes" }],
      ["ai_help_fail", { reason: "daily_limit" }],
    ];
    for (const [name, data] of cases) {
      expect(isAllowedEvent(name)).toBe(true);
      expect(sanitizeEventData(name, { ...data, questionId: 7, text: "x", selected: "Metoprolol" })).toEqual(data);
    }
  });
  it("drop any word that is not on the list", () => {
    expect(sanitizeEventData("ai_help_open", { way: "Metoprolol", outcome: "wrong", from: "my answer" })).toEqual({ outcome: "wrong" });
    expect(sanitizeEventData("ai_help_answer", { kind: "own words", ms: 4211, stored: "yes" })).toEqual({});
    expect(sanitizeEventData("ai_help_fail", { reason: "Warum ist das falsch" })).toEqual({});
  });
  it("time buckets", () => {
    expect([0, 999, 1_000, 2_999, 3_000, 5_999, 6_000, 9_999, 10_000, 90_000, -1, NaN].map(aiHelpMsBucket))
      .toEqual(["lt1s", "lt1s", "1to3s", "1to3s", "3to6s", "3to6s", "6to10s", "6to10s", "gt10s", "gt10s", "lt1s", "gt10s"]);
  });
});
