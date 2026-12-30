/**
 * Session length for "Offene Fehler wiederholen" (/quiz?practiceMode=wrong&open=1).
 *
 * The auto-start used the daily goal (20) as the session target for every
 * mode, so a learner with 7 mistakes saw "x von 20" and one with 45 stopped
 * after 20 with no count. The session is now exactly the learner's ready
 * mistakes (up to the server page cap): open ones whose next right answer
 * counts. Those right for the first time less than a day ago wait and are not
 * part of it. When the count is unknown the session is open-ended and ends
 * when the pool is empty. Never padded with other questions: the server pool
 * for this mode contains mistakes only.
 */
import { t, type Lang } from "@/lib/i18n";
import { MISTAKE_SESSION_CAP, type MistakeRound } from "@/lib/mistakes";

export { MISTAKE_SESSION_CAP };

export interface MistakeSessionPlan {
  /** Questions in this session; null = open-ended (count unknown). */
  target: number | null;
  /** Ready mistakes beyond the cap, to be reviewed in a follow-up round. */
  remaining: number;
}

export function planMistakeSession(readyTotal: number | null | undefined): MistakeSessionPlan {
  if (typeof readyTotal !== "number" || !Number.isFinite(readyTotal) || readyTotal < 0) {
    return { target: null, remaining: 0 };
  }
  const total = Math.floor(readyTotal);
  const target = Math.min(total, MISTAKE_SESSION_CAP);
  return { target, remaining: total - target };
}

/**
 * The questions of a round: those already answered in it (a resumed one), the ready mistakes and a
 * question opened from the list, which may be a waiting or a corrected one. Each counts once.
 * Null when the server could not read the round.
 */
export function mistakeRoundTotal(round: MistakeRound | null | undefined, extraIds: readonly number[] = []): number | null {
  if (!round || !Array.isArray(round.ready)) return null;
  return new Set([...round.ready, ...extraIds]).size;
}

const DATE_LOCALE: Partial<Record<Lang, string>> = { de: "de-AT" };

/** "Samstag, 2. Jänner, 09:15 Uhr (Wiener Zeit)", rounded up to the minute so it never names a time that is too early. */
export function countsAgainAt(iso: string | null | undefined, lang: Lang): string | null {
  const at = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(at)) return null;
  const minute = new Date(Math.ceil(at / 60_000) * 60_000);
  const locale = DATE_LOCALE[lang] ?? "en-GB";
  const date = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Vienna" }).format(minute);
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Vienna" }).format(minute);
  return t("a23_mis_when", lang).replace("{date}", date).replace("{time}", time);
}
