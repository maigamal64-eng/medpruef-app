import { describe, expect, it } from "vitest";
import { testBuilderCount } from "@/lib/test-builder-count";

const base = { targetCount: 20, subjectTotal: 7567, filter: "all", examYear: "", bookmarkCount: 0 };

describe("what the test builder promises", () => {
  it("is exact for all questions of the chosen subjects", () => {
    expect(testBuilderCount(base)).toEqual({ count: 20, exact: true, available: 7567 });
    expect(testBuilderCount({ ...base, targetCount: 500, subjectTotal: 41 })).toEqual({ count: 41, exact: true, available: 41 });
  });

  it("never shows the bank total for mistakes, unseen or saved questions, or a single exam year", () => {
    for (const filter of ["incorrect", "unused", "flagged"]) {
      expect(testBuilderCount({ ...base, filter, bookmarkCount: 30 })).toEqual({ count: 20, exact: false, available: null });
    }
    expect(testBuilderCount({ ...base, examYear: "2025" })).toEqual({ count: 20, exact: false, available: null });
  });

  it("caps a saved-questions round at the number of saved questions", () => {
    expect(testBuilderCount({ ...base, filter: "flagged", bookmarkCount: 7 }).count).toBe(7);
  });

  it("falls back to the chosen length while the subject counts are unknown", () => {
    expect(testBuilderCount({ ...base, subjectTotal: 0 })).toEqual({ count: 20, exact: true, available: null });
  });
});
