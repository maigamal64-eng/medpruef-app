import { afterEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OFFICIAL_SITTINGS } from "@/lib/exam-dates";
import { selectCalendarEntries } from "@/lib/exam-calendar";
import * as sittings from "@/lib/sitting-pages";

vi.stubGlobal("React", React);
afterEach(() => vi.unstubAllEnvs());

describe("/pruefungskalender: a dated entry leads to its own page", () => {
  const now = new Date("2026-12-27T10:00:00Z");
  const card = async (entry: ReturnType<typeof selectCalendarEntries>[number], lang: "de" | "en") => {
    const { CalendarCard } = await import("@/components/exam-calendar/CalendarSurface");
    return renderToStaticMarkup(React.createElement(CalendarCard, { entry, lang, now }));
  };
  const target = (html: string) => /href="(\/pruefungskalender\/[^"?]+)(\?lang=en)?"/.exec(html);

  it.each(["de", "en"] as const)("%s: every link opens an existing page, beside the present link", async (lang) => {
    vi.stubEnv("SITTING_PAGES_ENABLED", "true");
    const entries = selectCalendarEntries({ now });
    let linked = 0;
    for (const entry of entries) {
      const html = await card(entry, lang);
      expect(html).toContain(`href="/exam-formats/${entry.sitting.exam_key}${lang === "en" ? "?lang=en" : ""}"`);
      const m = target(html);
      const page = sittings.sittingPages().find((p) => p.examKey === entry.sitting.exam_key && p.slug === sittings.sittingSlug(entry.sitting));
      expect(!!m).toBe(!!page);
      if (!m) continue;
      linked++;
      expect(sittings.resolveSittingSlug(m[1].split("/").pop()!, now)).toMatchObject({ kind: "page", page: { date: entry.sitting.date } });
      expect(!!m[2]).toBe(lang === "en");
      expect(html).toMatch(/<a class="[^"]*mp-focusable[^"]*py-2\.5[^"]*"/);
    }
    expect(linked).toBeGreaterThan(5);
    expect(await card(entries.find((e) => e.sitting.date === "2027-02-03")!, lang)).toContain("/pruefungskalender/stichprobentest-innsbruck-2027-02-03");
  });
  it("past sittings, entries without a page and switched-off pages stay plain text", async () => {
    const entry = selectCalendarEntries({ now })[0];
    expect(target(await card(entry, "de"))).toBeNull(); // pages switched off
    vi.stubEnv("SITTING_PAGES_ENABLED", "true");
    const past = OFFICIAL_SITTINGS.find((s) => s.exam_key === "sip4a")!;
    expect(sittings.sittingPageHref(past, "de", new Date("2030-01-01T10:00:00Z"))).toBeNull();
    for (const s of OFFICIAL_SITTINGS.filter((r) => r.window_unconfirmed)) expect(sittings.sittingPageHref(s, "de", now)).toBeNull();
  });
});
