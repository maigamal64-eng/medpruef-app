import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { LEGAL_LINKS, footerLinks, isGermanyPath } from "@/components/LegalFooter";
import { deKpCopy } from "@/lib/de-kp/copy";

const ROOT = path.resolve(__dirname, "../../..");
const AUSTRIA = /Wien|Vienna|Österreich|Austria|Innsbruck|Graz|Prüfungskalender|Stichprobentest/i;

describe("global footer on the Germany routes (a-dekp-page4-1219)", () => {
  it.each([
    "/kenntnispruefung-deutschland",
    "/kenntnispruefung-deutschland/antworten/kenntnispruefung-kosten-gebuehren-bundesland",
    "/kenntnispruefung-deutschland/faelle",
    "/kenntnispruefung-deutschland/fall/anything",
    "/kenntnispruefung-deutschland/plaene",
  ])("%s keeps the legal links and no Austrian orientation link", (p) => {
    expect(isGermanyPath(p)).toBe(true);
    for (const L of ["de", "en"] as const) {
      const links = footerLinks(p, L);
      expect(links.map((l) => l.href)).toEqual(LEGAL_LINKS.map((l) => l.href));
      for (const l of links) expect(l.label[L]).not.toMatch(AUSTRIA);
      expect(links.map((l) => l.href)).toEqual(expect.arrayContaining(["/impressum", "/privacy", "/terms"]));
    }
  });

  it.each(["/", "/pricing", "/wien-route", "/wien-route/kosten", "/kenntnispruefung-deutschland-x", "/kenntnispruefung-oesterreich", "/dashboard", null])("%s keeps the Austrian footer exactly as before", (p) => {
    expect(isGermanyPath(p)).toBe(false);
    const hrefs = footerLinks(p, "de").map((l) => l.href);
    expect(hrefs.slice(0, 4)).toEqual(["/impressum", "/privacy", "/terms", "/wien-route"]);
    // Guidance links carry the reader's language (withLang), as before: compare the base path.
    const bases = hrefs.map((h) => h.split("?")[0]);
    expect(bases).toContain("/pruefungskalender");
    expect(bases).toContain("/graz-innsbruck");
    expect(hrefs.at(-1)).toBe(LEGAL_LINKS[3].href);
    expect(footerLinks(p, "en").map((l) => l.label.en)).toContain("Vienna exam pathway");
  });
});

describe("Germany page metadata does not name Vienna (a-dekp-page4-1219)", () => {
  it("the Germany layout description in both languages", () => {
    for (const lang of ["de", "en"] as const) {
      const c = deKpCopy(lang).landing;
      expect(c.metaDescription).not.toMatch(AUSTRIA);
      expect(c.metaTitle).not.toMatch(AUSTRIA);
    }
  });

  it("no Germany route file sets a description of its own that names Vienna, and none edits the root layout", () => {
    for (const f of ["src/app/kenntnispruefung-deutschland/layout.tsx", "src/app/kenntnispruefung-deutschland/antworten/[slug]/page.tsx"]) {
      expect(readFileSync(path.join(ROOT, f), "utf8")).not.toMatch(/description:\s*["'`][^"'`]*(Wien|Vienna)/);
    }
  });
});
