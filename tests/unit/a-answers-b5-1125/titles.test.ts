import { afterEach, describe, expect, it, vi } from "vitest";
import { guidanceMetadata } from "@/lib/seo/gsc";
import { GUIDANCE_SEO_COPY } from "@/lib/seo/gsc-copy";
import { ANSWER_PAGES } from "@/lib/answer-pages/registry";

afterEach(() => vi.unstubAllEnvs());

const ON = { SEO_GSC_COPY_ENABLED: "true" };
const SUFFIX = " | MedPrüf";
// Same guard as the b4 test: no dates, prices, dashes, exclamation marks, and no "official" for our own copy.
const BANNED = /[–—!]|€|\bEUR\b|\b20\d{2}\b|\boffiziell|\bofficial\b/i;
const ROUTES = ["/exam-formats", "/exam-formats/kommission", "/exam-formats/gerichtsmedizin", "/graz-innsbruck"];
const PAGES = [
  "nostrifizierung-medizin-wien-ablauf-schritte",
  "aerzteliste-berufsberechtigung-nach-nostrifizierung",
  "ergaenzungspruefungen-innsbruck-nach-stichprobentest",
  "sip-ergebnis-wann-feedback-wo",
  "pruefungsformat-mc-kaf-wann-bekannt",
  "oeif-foerderung-berufsanerkennung-was-gefoerdert",
  "deutschkenntnisse-nostrifizierung-c1-sprachpruefung",
  "pruefungsanmeldung-schritte-sip-stichprobentest",
];

describe("a-answers-b5-1125 deliverable 1: search titles and descriptions", () => {
  const entries = ROUTES.flatMap((path) => (["de", "en"] as const).map((lang) => ({ path, lang, ...GUIDANCE_SEO_COPY[path][lang] })));

  it.each(entries)("$path $lang: title under 60 with the suffix, description under 155, no banned wording", ({ title, description }) => {
    expect(`${title}${SUFFIX}`.length).toBeLessThan(60);
    expect(description.length).toBeLessThan(155);
    for (const text of [title, description]) expect(text).not.toMatch(BANNED);
  });

  it("guidanceMetadata gives the new copy with the flag on and nothing with it off", () => {
    const m = guidanceMetadata("/graz-innsbruck", ON, "en");
    expect(m.title).toBe(`Graz and Innsbruck: nostrification, sources${SUFFIX}`);
    expect(m.description).toBe(GUIDANCE_SEO_COPY["/graz-innsbruck"].en.description);
    expect(guidanceMetadata("/exam-formats", {}, "de").title).toBeUndefined();
  });

  it.each(PAGES.flatMap((slug) => (["de", "en"] as const).map((lang) => ({ slug, lang }))))("$slug $lang (answer page): seo_title and description fit and are clean", ({ slug, lang }) => {
    vi.stubEnv("ANSWER_PAGES_ENABLED", "true");
    const page = ANSWER_PAGES.find((p) => p.slug === slug)!;
    expect(page).toBeDefined();
    expect(`${page.seo_title![lang]}${SUFFIX}`.length).toBeLessThan(60);
    expect(page.description[lang].length).toBeLessThan(155);
    for (const text of [page.seo_title![lang], page.description[lang]]) expect(text).not.toMatch(BANNED);
  });
});
