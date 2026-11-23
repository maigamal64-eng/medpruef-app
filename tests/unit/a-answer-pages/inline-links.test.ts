import { describe, expect, it } from "vitest";
import { ANSWER_PAGES } from "@/lib/answer-pages/registry";
import { ANSWER_SLUG_GATES } from "@/lib/answer-pages/slugs";

// a-answer-crawl-links-1123: the eight Google-content pages need an in-body link from a
// page Google already crawls (the shared related-guides lists carry little discovery weight).
const NEW_SLUGS = [
  "nostrifizierung-pruefung-wiederholen-wie-oft",
  "sip4a-sip5a-bloecke-wiederholen-ganze-pruefung",
  "stichprobentest-offizielle-fragen-uebungsmaterial",
  "stichprobentest-lernplan-zwoelf-wochen",
  "nostrifizierung-graz-humanmedizin-unterlagen",
  "nostrifizierung-wohnsitz-zustellungsbevollmaechtigter",
  "deutsch-c1-zertifikat-nostrifizierung-wie-alt",
  "kenntnispruefung-vorbereitungskurs-oder-selbststudium-oesterreich",
];
const INLINE = /\[([^\]]+)\]\((\/blog\/[a-z0-9-]+)\)/g;

function inlineLinks(lang: "de" | "en") {
  return ANSWER_PAGES.flatMap((page) => page.sections.flatMap((s) => s.paragraphs.flatMap((p) => [...p[lang].matchAll(INLINE)].map((m) => ({ host: page.slug, href: m[2] })))));
}

describe("inline body links between answer pages", () => {
  it("every inline link points to a German answer slug, in both languages", () => {
    for (const lang of ["de", "en"] as const) for (const { href, host } of inlineLinks(lang)) {
      expect(ANSWER_SLUG_GATES, `${host}: ${href}`).toHaveProperty(href.slice("/blog/".length));
      expect(ANSWER_PAGES.some((p) => p.slug === href.slice("/blog/".length)), `${host}: ${href} must be the German slug`).toBe(true);
    }
  });

  it("the German and English paragraph carry the same links", () => {
    expect(inlineLinks("en")).toEqual(inlineLinks("de"));
  });

  it("each of the eight new pages has at least one inline link from another page", () => {
    const linked = new Set(inlineLinks("de").filter((l) => l.href !== `/blog/${l.host}`).map((l) => l.href.slice("/blog/".length)));
    for (const slug of NEW_SLUGS) expect(linked.has(slug), slug).toBe(true);
  });
});
