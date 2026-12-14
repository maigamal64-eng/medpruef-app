import type { DeKpAnswerLang } from "./types";

const LOCALE: Record<DeKpAnswerLang, string> = { de: "de-DE", en: "en-GB" };

/** "14. Dezember 2026" / "14 December 2026" for an ISO date; German locale de-DE, Berlin time. */
export function formatAnswerDate(value: string, lang: DeKpAnswerLang): string {
  return new Intl.DateTimeFormat(LOCALE[lang], {
    day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Berlin",
  }).format(new Date(`${value}T12:00:00Z`));
}
