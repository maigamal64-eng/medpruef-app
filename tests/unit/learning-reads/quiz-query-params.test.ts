/** The quiz's question request: which pool a builder round draws from. */
import { describe, expect, it } from "vitest";
import { buildQueryParams } from "@/app/quiz/_parts/query-params";
import type { QuizConfig } from "@/components/QuizSetup";

const config = (over: Partial<QuizConfig> = {}): QuizConfig => ({
  topics: [], tags: [], targetCount: 20, timeLimitMin: null, examDateFrom: null, examDateTo: null, examSource: "kenntnispruefung", ...over,
});

describe("mistakes rounds", () => {
  it("'Falsch beantwortet' and the 'Schwache Themen' preset practise open mistakes", () => {
    const params = buildQueryParams(config({ filter: "incorrect" }), "u1");
    expect(params.get("practiceMode")).toBe("wrong");
    expect(params.get("open")).toBe("1");
  });
  it("so does every link into the mistakes mode", () => {
    expect(buildQueryParams(config(), "u1", [], "wrong").get("open")).toBe("1");
  });
  it("other modes never ask for it", () => {
    for (const params of [buildQueryParams(config({ filter: "unused" }), "u1"), buildQueryParams(config(), "u1", [], "review"), buildQueryParams(config(), "u1")]) {
      expect(params.has("open")).toBe(false);
    }
  });
});

describe("saved questions", () => {
  it("a round shorter than the saved list is drawn at random from the unseen rest", () => {
    const params = buildQueryParams(config({ filter: "flagged", flaggedIds: [1, 2, 3, 4], targetCount: 2 }), "u1", [2]);
    expect(params.get("ids")).toBe("1,3,4");
    expect(params.get("draw")).toBe("random");
  });
  it("a handed-over list that is served in full needs no draw", () => {
    expect(buildQueryParams(config({ filter: "flagged", flaggedIds: [1, 2], targetCount: 2 }), "u1").has("draw")).toBe(false);
  });
});
