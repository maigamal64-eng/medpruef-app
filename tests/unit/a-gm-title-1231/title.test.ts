import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { guidanceMetadata } from "@/lib/seo/gsc";
import { GUIDANCE_SEO_COPY } from "@/lib/seo/gsc-copy";
import { GUIDANCE_ROUTES } from "@/lib/guidance/routes";

// Same guard as the b4 and b5 search copy tests.
const BANNED = /[–—!]|€|\bEUR\b|\b20\d{2}\b|\boffiziell|\bofficial\b/i;

describe("a-gm-title-1231: /gerichtsmedizin", () => {
  it.each(["de", "en"] as const)("%s: search copy fits and no longer says in preparation", (lang) => {
    const { title, description } = GUIDANCE_SEO_COPY["/gerichtsmedizin"][lang];
    expect(`${title} | MedPrüf`.length).toBeLessThan(60);
    expect(description.length).toBeLessThan(155);
    for (const text of [title, description]) expect(text).not.toMatch(BANNED);
    expect(guidanceMetadata("/gerichtsmedizin", { SEO_GSC_COPY_ENABLED: "true" }, lang).title).toBe(`${title} | MedPrüf`);
    expect(GUIDANCE_ROUTES.find((r) => r.path === "/gerichtsmedizin")!.label[lang]).not.toMatch(/Vorbereitung|preparation/);
  });

  it.each(["de", "en"] as const)("%s: the shared card carries this page's own words, language and address", (lang) => {
    const { title, description } = GUIDANCE_SEO_COPY["/gerichtsmedizin"][lang];
    const meta = guidanceMetadata("/gerichtsmedizin", { SEO_GSC_COPY_ENABLED: "true" }, lang);
    const url = `https://medpruf.com/gerichtsmedizin${lang === "en" ? "?lang=en" : ""}`;
    expect(meta.openGraph).toMatchObject({ title, description, url, locale: lang === "en" ? "en_GB" : "de_AT" });
    expect(meta.twitter).toMatchObject({ title, description });
    expect(`${title} ${description}`).not.toMatch(/SIP|150/);
  });

  it("a page without its own search copy keeps the site card", () => {
    const route = GUIDANCE_ROUTES.find((r) => !GUIDANCE_SEO_COPY[r.path])!;
    expect(guidanceMetadata(route.path, { SEO_GSC_COPY_ENABLED: "true" }, "de").openGraph).toBeUndefined();
  });

  it("the Pro note stands above both practice links", () => {
    const src = readFileSync("src/app/gm-practice/_parts/GmPracticeBlock.tsx", "utf8");
    expect(src.split("{c.pagePro}")).toHaveLength(2);
    expect(src.indexOf("{c.pagePro}")).toBeLessThan(src.indexOf("GM_DRILL_HREF} "));
  });
});
