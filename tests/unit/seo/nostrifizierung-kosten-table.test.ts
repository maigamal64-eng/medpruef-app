import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ANSWER_PAGES, answerPath } from "@/lib/answer-pages/registry";

(globalThis as { React?: unknown }).React = React;

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  usePathname: () => "/blog", useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => { vi.unstubAllEnvs(); });

const page = () => ANSWER_PAGES.find((p) => p.slug === "nostrifizierung-dauer-kosten-ueberblick")!;
const table = () => page().sections.find((s) => s.table)!.table!;

describe("itemised cost table of the duration and costs guide", () => {
  it("keeps its URLs and has the table with the official fee row first", () => {
    expect(answerPath(page(), "de")).toBe("/blog/nostrifizierung-dauer-kosten-ueberblick");
    expect(answerPath(page(), "en")).toBe("/blog/nostrification-austria-duration-costs");
    const rows = table().rows;
    expect(rows[0].amount.de).toMatch(/EUR 150/);
    expect(rows[0].source.href).toBe("https://www.meduniwien.ac.at/web/studium-weiterbildung/nostrifizierung/antragstellung/");
  });

  it("every other row reads nicht gefunden with its official link and read date", () => {
    for (const row of table().rows.slice(1)) {
      expect(row.amount.de).toMatch(/nicht gefunden/);
      expect(row.amount.en).toMatch(/No current official amount found/);
      expect(row.source.href).toMatch(/^https:\/\//);
      expect(row.source.read_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(table().rows.length).toBe(7);
  });

  it("carries no MedPrüf price and no amount except EUR 150, and no dash", () => {
    const text = JSON.stringify(page());
    expect(text).not.toMatch(/[–—]/);
    expect(text).not.toMatch(/€|\bEUR\s*(?!150\b)\d/);
    expect(text).not.toMatch(/\b(19|24|49|59|100|119|129|179|199)\s*(€|euro|eur)/i);
  });

  it("renders the table, the optional-costs block and the date stamp, in both languages", () => {
    return import("@/components/answer-pages/AnswerPageView").then(({ default: View }) => {
      vi.stubEnv("ANSWER_PAGES_ENABLED", "true");
      for (const lang of ["de", "en"] as const) {
        const html = renderToStaticMarkup(React.createElement(View, { page: page(), lang, now: new Date("2026-12-08T08:00:00Z") }));
        expect(html).toContain("data-answer-table");
        expect(html).toContain(lang === "de" ? "Optionale Kosten" : "Optional costs");
        expect(html).toContain(lang === "de" ? "8. Dezember 2026" : "8 December 2026");
        expect(html).toContain("EUR 150");
      }
    });
  });

  it("every claim id used by a section exists", () => {
    const ids = new Set(page().claims.map((c) => c.id));
    for (const s of page().sections) for (const id of s.claims) expect(ids.has(id), id).toBe(true);
  });
});
