// Values of the February SIP sitting for copy (a-sipfeb-answers-1221). Copy names a date
// only through one of these placeholders; every value comes from OFFICIAL_SITTINGS.
import { OFFICIAL_SITTINGS, type OfficialSitting } from "@/lib/exam-dates";
import { formatGuidanceDate } from "@/lib/guidance/facts";
import type { AnswerLang } from "./types";

const LANGS: readonly { lang: AnswerLang; suffix: "De" | "En" }[] = [{ lang: "de", suffix: "De" }, { lang: "en", suffix: "En" }];
const LOCALE: Record<AnswerLang, string> = { de: "de-AT", en: "en-GB" };
const RANGE: Record<AnswerLang, (day: number, closes: string) => string> = {
  de: (day, closes) => `${day}. bis ${closes}`,
  en: (day, closes) => `${day} to ${closes}`,
};

const TO: Record<AnswerLang, string> = { de: "bis", en: "to" };

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const format = (iso: string, lang: AnswerLang, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(LOCALE[lang], { ...options, timeZone: "Europe/Vienna" }).format(at(iso));

/** The one SIP sitting of `exam` in `month` (YYYY-MM). */
function sipIn(exam: "sip4a" | "sip5a", month: string, sittings: readonly OfficialSitting[]): OfficialSitting | undefined {
  return sittings.find((s) => s.exam_key === exam && s.date.startsWith(month));
}

/** Registration window within one month: "4. bis 18. Jänner 2027", "4 to 18 January 2027". */
function windowText(opens: string, closes: string, lang: AnswerLang): string {
  return RANGE[lang](Number(opens.slice(8)), formatGuidanceDate(closes, lang));
}

/**
 * Empty when the February rows are missing or the two exams no longer share one
 * window inside one month: the placeholders then stay visible and a test fails.
 */
export function sittingPlaceholders(sittings: readonly OfficialSitting[] = OFFICIAL_SITTINGS): Record<string, string> {
  const sip4a = sipIn("sip4a", "2027-02", sittings);
  const sip5a = sipIn("sip5a", "2027-02", sittings);
  const march = sipIn("sip4a", "2027-03", sittings);
  const april = sipIn("sip4a", "2027-04", sittings);
  if (!sip4a || !sip5a || !march || !april) return {};
  const { registration_opens: opens, registration_closes: closes } = sip4a;
  if (!opens || !closes || opens.slice(0, 7) !== closes.slice(0, 7)) return {};
  if (sip5a.registration_opens !== opens || sip5a.registration_closes !== closes) return {};
  if (sipIn("sip5a", "2027-03", sittings)?.date !== march.date) return {};
  const march5a = sipIn("sip5a", "2027-03", sittings);
  // Only a confirmed window both exams share is named; otherwise the placeholder stays visible and a test fails.
  const shared = [march, march5a].every((s) => s && !s.window_unconfirmed && s.registration_opens && s.registration_opens === march.registration_opens && s.registration_closes === march.registration_closes);
  const marchWindow = shared ? { opens: march.registration_opens!, closes: march.registration_closes! } : null;
  return Object.fromEntries(LANGS.flatMap(({ lang, suffix }) => [
    [`sipFebMonth${suffix}`, format(sip4a.date, lang, { month: "long", year: "numeric" })],
    [`sipFebName${suffix}`, format(sip4a.date, lang, { month: "long" })],
    [`sip4aFeb${suffix}`, formatGuidanceDate(sip4a.date, lang)],
    [`sip5aFeb${suffix}`, formatGuidanceDate(sip5a.date, lang)],
    [`sipFebWindow${suffix}`, windowText(opens, closes, lang)],
    [`sipFebCloses${suffix}`, formatGuidanceDate(closes, lang)],
    [`sipMar${suffix}`, formatGuidanceDate(march.date, lang)],
    ...(marchWindow ? [[`sipMarWindow${suffix}`, `${formatGuidanceDate(marchWindow.opens, lang)} ${TO[lang]} ${formatGuidanceDate(marchWindow.closes, lang)}`]] : []),
    [`sipMarName${suffix}`, format(march.date, lang, { month: "long" })],
    [`sipAprName${suffix}`, format(april.date, lang, { month: "long" })],
  ]));
}

export const SITTING_PLACEHOLDERS: Record<string, string> = sittingPlaceholders();
