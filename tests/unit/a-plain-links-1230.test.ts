import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import sitemap from "@/app/sitemap";
import { langQuery } from "@/lib/guidance/lang-query";
import { withLang } from "@/lib/guidance/public-links";
import { carriesGerman } from "@/components/guidance/KeepGerman";
import { newestDay, PAGE_CHANGED_ON } from "@/lib/seo/page-dates";

beforeEach(() => { for (const k of ["ANSWER_PAGES_ENABLED", "SITTING_PAGES_ENABLED"]) vi.stubEnv(k, "true"); });
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("internal links name the address the sitemap names", () => {
  it("German is the plain address, English keeps its own", () => {
    expect(langQuery("de")).toBe("");
    expect(langQuery("en")).toBe("?lang=en");
    expect(withLang("/pruefungskalender", "de")).toBe("/pruefungskalender");
    expect(withLang("/pruefungskalender", "en")).toBe("/pruefungskalender?lang=en");
  });
  it("no public page builds a ?lang=${lang} link by hand (de copy); switches and the Germany practice are apart", () => {
    const hits = execSync("grep -rnF '?lang=${lang}`' src/app src/components src/lib || true", { encoding: "utf8" }).split("\n")
      .filter((l) => l && !/de-kp|src\/app\/gratis|src\/app\/api/.test(l));
    expect(hits).toEqual([]);
  });
  it("/stichprobentest is linked from the calendar and from the subjects guide", () => {
    expect(readFileSync("src/components/exam-calendar/CalendarSurface.tsx", "utf8")).toContain('href="/stichprobentest"');
    const guide = JSON.parse(readFileSync("src/lib/answer-pages/pages.articles.json", "utf8")).pages.find((p: { slug: string }) => p.slug === "stichprobentest-faecher-fragen-vorbereitung");
    expect(JSON.stringify(guide.sections)).toContain('"/stichprobentest"');
  });
});

describe("a German reader with an English browser stays in German", () => {
  it("a plain guide link followed on a German page carries German", () => {
    for (const href of ["/wien-route", "/wien-route/rez-gm-anmeldung", "/exam-formats/sip4a#dates", "/pruefungskalender/stichprobentest-innsbruck-2027-02-03", "/korrekturen?utm_source=x"])
      expect(carriesGerman(href, "de", "en"), href).toBe(true);
  });
  it("nothing is stored for an English page, a German reader, a link with its own language or any other page", () => {
    expect(carriesGerman("/wien-route", "en", "en")).toBe(false);
    expect(carriesGerman("/wien-route", "de", "de")).toBe(false);
    for (const href of ["/wien-route?lang=en", "/wien-route?lang=de", "/faq", "/quiz?free=1", "https://www.meduniwien.ac.at/", "#dates", null])
      expect(carriesGerman(href, "de", "en"), String(href)).toBe(false);
  });
  it("the guides with an address per language and the corrections page mount it", () => {
    for (const file of ["src/components/answer-pages/AnswerShell.tsx", "src/app/korrekturen/page.tsx"])
      expect(readFileSync(file, "utf8"), file).toContain("<KeepGerman lang={lang} />");
  });
});

describe("sitemap dates", () => {
  it("do not move with the clock of the deploy and are never in the future", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T09:15:00Z"));
    const a = sitemap();
    vi.setSystemTime(new Date("2026-12-31T21:45:00Z"));
    const b = sitemap();
    expect(b.map((e) => String(e.lastModified))).toEqual(a.map((e) => String(e.lastModified)));
    for (const e of a) {
      expect(e.lastModified, e.url).toBeInstanceOf(Date);
      expect((e.lastModified as Date).getTime(), e.url).toBeLessThanOrEqual(Date.parse("2026-12-31T00:00:00Z"));
    }
    for (const d of Object.values(PAGE_CHANGED_ON)) expect(d).toMatch(/^2026-\d\d-\d\d$|^20(2[7-9]|3\d)-\d\d-\d\d$/);
  });
  it("newestDay ignores entries dated later than today", () => {
    expect(newestDay(["2026-12-01", undefined, "2027-01-05"], new Date("2026-12-31T09:00:00Z"))?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(newestDay([], new Date())).toBeUndefined();
  });
});
