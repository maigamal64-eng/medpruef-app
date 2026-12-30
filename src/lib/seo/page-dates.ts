/**
 * The day the CONTENT of a public page last changed, for <lastmod> in the sitemap.
 * Search engines ignore the field once it is wrong, and until 28 Dec 2026 a dozen pages
 * claimed the moment of the deploy. Change the date in the same commit as the page's text;
 * a design or link change does not count. Dates are never in the future (unit test).
 */
export const PAGE_CHANGED_ON = {
  "/": "2026-12-27",
  "/pricing": "2026-12-28",
  "/kenntnispruefung-wien": "2026-12-08",
  "/stichprobentest": "2026-10-19",
  "/pharmakologie-pruefung-wien": "2026-10-21",
  "/lernplan": "2026-12-28",
  "/selbsttest": "2026-12-27",
  "/kooperation": "2026-10-15",
  "/about": "2026-10-12",
  "/materials": "2026-10-13",
  "/find-your-path": "2026-12-27",
  "/faq": "2026-12-28",
  "/privacy": "2026-12-28",
  "/terms": "2026-12-28",
  "/impressum": "2026-10-12",
} as const;

export const pageChangedOn = (path: keyof typeof PAGE_CHANGED_ON): Date => new Date(`${PAGE_CHANGED_ON[path]}T00:00:00Z`);

/** The newest of the given ISO days that is not after `now`; a dated entry prepared for a later release does not count yet. */
export function newestDay(days: readonly (string | undefined)[], now: Date): Date | undefined {
  const today = now.toISOString().slice(0, 10);
  const last = days.filter((d): d is string => !!d).map((d) => d.slice(0, 10)).filter((d) => d <= today).sort().pop();
  return last ? new Date(`${last}T00:00:00Z`) : undefined;
}
