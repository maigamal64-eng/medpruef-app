/**
 * Sitemap list of the Germany answer pages, kept as plain literals so the flag reader
 * (src/lib/de-kp/index.ts, imported by client components and the sitemap) does not pull the page
 * data into a bundle. A unit test asserts this list equals the data files.
 */
export const DE_KP_ANSWER_SITEMAP: readonly { path: string; checked_on: string }[] = [
  { path: "/kenntnispruefung-deutschland/antworten/arztbrief-kenntnispruefung-schriftlicher-bericht", checked_on: "2026-12-14" },
  { path: "/kenntnispruefung-deutschland/antworten/kenntnispruefung-arzt-ablauf-dauer", checked_on: "2026-12-14" },
  { path: "/kenntnispruefung-deutschland/antworten/kenntnispruefung-nicht-bestanden-wiederholen", checked_on: "2026-12-14" },
  { path: "/kenntnispruefung-deutschland/antworten/kenntnispruefung-oder-gleichwertigkeitspruefung", checked_on: "2026-12-16" },
  { path: "/kenntnispruefung-deutschland/antworten/kenntnispruefung-kosten-gebuehren-bundesland", checked_on: "2026-12-19" },
  { path: "/kenntnispruefung-deutschland/antworten/kenntnispruefung-vorbereitung-kurs-oder-selbststudium", checked_on: "2026-12-14" },
];
