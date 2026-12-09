import { describe, expect, it } from "vitest";
import { mistakesHref, roundEndReviewEnabled, showRoundEndReview } from "@/app/quiz/_parts/round-end-review-rule";

describe("showRoundEndReview", () => {
  it("shows with at least one miss", () => {
    expect(showRoundEndReview({ enabled: true, graded: 10, correct: 7 })).toBe(true);
    expect(showRoundEndReview({ enabled: true, graded: 1, correct: 0 })).toBe(true);
  });
  it("does not show on a perfect round", () => {
    expect(showRoundEndReview({ enabled: true, graded: 10, correct: 10 })).toBe(false);
  });
  it("does not show when nothing was graded", () => {
    expect(showRoundEndReview({ enabled: true, graded: 0, correct: 0 })).toBe(false);
  });
  it("does not show with the flag off", () => {
    expect(showRoundEndReview({ enabled: false, graded: 10, correct: 3 })).toBe(false);
  });
});

describe("roundEndReviewEnabled", () => {
  it("is on only for the literal true", () => {
    expect(roundEndReviewEnabled({ NEXT_PUBLIC_ROUND_END_REVIEW: "true" })).toBe(true);
    for (const v of [undefined, "", "1", "TRUE", "false"]) expect(roundEndReviewEnabled({ NEXT_PUBLIC_ROUND_END_REVIEW: v })).toBe(false);
  });
});

describe("mistakesHref", () => {
  it("carries the bank and no topic with zero or several topics", () => {
    expect(mistakesHref("kenntnispruefung", [])).toBe("/mistakes?examSource=kenntnispruefung");
    expect(mistakesHref("pharma", ["a", "b"])).toBe("/mistakes?examSource=pharma");
  });
  it("adds the topic when exactly one is selected, encoded", () => {
    expect(mistakesHref("kmp_innsbruck", ["Innere Medizin"])).toBe("/mistakes?examSource=kmp_innsbruck&topic=Innere%20Medizin");
  });
});
