import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import RoundEndReview from "@/app/quiz/_parts/RoundEndReview";

(globalThis as { React?: unknown }).React = React;

// .test.ts (no JSX): vitest.config includes tests/unit/**/*.test.ts only.
describe("RoundEndReview render", () => {
  it("renders the DE link to the mistakes page with the one topic", () => {
    const html = renderToStaticMarkup(React.createElement(RoundEndReview, { lang: "de", examSource: "pharma", topics: ["Kardio"], signedIn: true, tier: "free" }));
    expect(html).toContain('href="/mistakes?examSource=pharma&amp;topic=Kardio"');
    expect(html).toContain("Fehler wiederholen");
    expect(html).toContain("Gehen Sie Ihre offenen Fehler durch.");
    expect(html).toContain('aria-describedby="round-end-review-hint"');
    expect(html).not.toMatch(/[—–]/);
  });
  it("renders the EN copy without a topic param for zero topics", () => {
    const html = renderToStaticMarkup(React.createElement(RoundEndReview, { lang: "en", examSource: "pharma", topics: [], signedIn: false, tier: "free" }));
    expect(html).toContain("Review your mistakes");
    expect(html).toContain("Go back over your open mistakes.");
    expect(html).toContain('href="/mistakes?examSource=pharma"');
    expect(html).not.toMatch(/[—–]/);
  });
  it("leaves the topic out for two or more topics", () => {
    const html = renderToStaticMarkup(React.createElement(RoundEndReview, { lang: "en", examSource: "kmp_innsbruck", topics: ["A", "B"], signedIn: true, tier: "pro" }));
    expect(html).toContain('href="/mistakes?examSource=kmp_innsbruck"');
  });
});
