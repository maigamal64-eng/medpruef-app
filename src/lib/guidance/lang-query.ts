/**
 * The language part of an internal link to a German and English page.
 * German is the plain address: the sitemap and the canonical tag name it, so our own
 * links must too (28 Dec 2026: 121 pages linked the ?lang=de copy and Google took the
 * copy instead of the page). English keeps its own address, ?lang=en.
 * A language SWITCH still sends ?lang=de on purpose: that is an explicit choice.
 */
export function langQuery(lang: "de" | "en"): "" | "?lang=en" {
  return lang === "en" ? "?lang=en" : "";
}
