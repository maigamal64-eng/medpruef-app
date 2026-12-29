import * as React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { sittingFit } from "@/lib/pricing-v2/fit";
import { fitLines } from "@/app/pricing/_parts/fit-copy";

(globalThis as { React?: unknown }).React = React;
const { createElement } = React;
vi.mock("@/components/ui", () => ({ Dialog: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children) }));
vi.mock("@/lib/tracker", () => ({ trackEvent: vi.fn() }));

// Money review of 27 Dec 2026, finding F2: the total to the exam date stands in the last step before paying.
const DAY = 86_400_000;
const NOW = new Date("2026-12-28T10:00:00Z");
const total = (days: number, lang: "de" | "en") => {
  const d = new Date(NOW.getTime() + days * DAY).toISOString().slice(0, 10);
  return fitLines(sittingFit({ date: d, lastDay: d }, NOW, { guard: false }).plans.sitting_pass, lang);
};
const sheet = async (lang: "de" | "en", totalLines?: string[]) => {
  const { default: Sheet } = await import("@/app/pricing/_parts/CheckoutConfirmSheet");
  return renderToStaticMarkup(createElement(Sheet, { tier: "sitting_pass", lang, extendsFrom: null, email: null, onConfirm: () => {}, onClose: () => {}, totalLines }));
};

describe("the confirmation before paying", () => {
  it("names the charges and the total up to the sitting, once, before the next charge", async () => {
    const de = await sheet("de", total(150, "de"));
    expect(de.split("2 Abbuchungen, zusammen 118 €")).toHaveLength(2);
    expect(de.indexOf("Heute: 59 €")).toBeLessThan(de.indexOf("zusammen 118 €"));
    expect(de.indexOf("zusammen 118 €")).toBeLessThan(de.indexOf("Nächste Abbuchung am"));
    expect(await sheet("en", total(150, "en"))).toContain("2 charges, 118 € in total");
    expect(await sheet("de", total(40, "de"))).toContain("90 Tage reichen bis zu Ihrem Termin: einmal 59 €");
  });
  it("without a sitting it stays as it was", async () => {
    expect(await sheet("de")).toBe(await sheet("de", []));
    expect(await sheet("de")).not.toContain("Bis zu Ihrem Termin");
  });
  it("the pricing page hands the card's own lines to the pass confirmation", () => {
    expect(readFileSync("src/app/pricing/PricingClient.tsx", "utf8")).toContain('totalLines={confirmTier === "sitting_pass" && fit ? fitLines(fit.plans.sitting_pass, lang) : []}');
  });
});
