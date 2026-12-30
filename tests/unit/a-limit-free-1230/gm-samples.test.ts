import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GM_SAMPLES } from "@/lib/gm-practice/samples";

(globalThis as { React?: unknown }).React = React;

describe("three open forensic medicine questions", () => {
  it("holds three questions, each with five options, one right index and a source", () => {
    expect(GM_SAMPLES.map((s) => s.id)).toEqual([115153, 115145, 115118]);
    expect(GM_SAMPLES.map((s) => s.options[s.correct])).toEqual([
      "Kohlenmonoxidvergiftung", "Ausgebildete Totenflecke", "Eigenmächtige Heilbehandlung nach § 110 StGB",
    ]);
    for (const s of GM_SAMPLES) {
      expect(new Set(s.options).size).toBe(5);
      expect(s.sourceUrl).toMatch(/^https:\/\//);
      expect(s.explanation.length).toBeGreaterThan(40);
    }
  });

  it.each(["de", "en"])("%s: stands above the Pro buttons and hides the answer before a pick", async (lang) => {
    const { GmPracticeBlock } = await import("@/app/gm-practice/_parts/GmPracticeBlock");
    const html = renderToStaticMarkup(React.createElement(GmPracticeBlock, { lang }));
    expect(html).toContain('id="beispielfragen"');
    expect(html.indexOf("data-gm-samples")).toBeLessThan(html.indexOf("data-gm-practice"));
    expect(html.match(/data-option-state="open"/g)).toHaveLength(5);
    expect(html).not.toContain(GM_SAMPLES[0].explanation.slice(0, 40));
    expect(html).not.toContain("data-gm-sample-result");
  });

  it("is linked from the empty state of this subject only", async () => {
    const { default: FreeTopicEmpty } = await import("@/components/FreeTopicEmpty");
    const html = (topic: string, reason: "no_free_in_topic" | "all_seen", lang: string) =>
      renderToStaticMarkup(React.createElement(FreeTopicEmpty, { lang, topic, reason, topics: [], examSource: "pharma" }));
    expect(html("Gerichtsmedizin", "no_free_in_topic", "en")).toContain('href="/gerichtsmedizin?lang=en#beispielfragen"');
    expect(html("Gerichtsmedizin", "no_free_in_topic", "de")).toContain('href="/gerichtsmedizin#beispielfragen"');
    expect(html("Kardiologie", "no_free_in_topic", "de")).not.toContain("beispielfragen");
  });
});
