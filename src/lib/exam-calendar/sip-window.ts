// The next SIP registration window (push plan, move 3), read from OFFICIAL_SITTINGS
// through the calendar rows. No date is written here: a closed window gives way to the
// next one, and a window nobody confirmed is never named, only its sitting.
import { calendarRows, type CalendarRow } from "@/lib/exam-calendar";
import { rowWindowState, type WindowState } from "@/lib/sitting-pages";
import { viennaToday, type OfficialSitting } from "@/lib/exam-dates";

export type SipKey = "sip4a" | "sip5a";
export const isSipKey = (key: string): key is SipKey => key === "sip4a" || key === "sip5a";

export interface SipWindow {
  opens: string;
  closes: string;
  state: Exclude<WindowState, "closed">;
  sourceUrl: string;
  /** The sittings that share this window, by date. */
  sittings: OfficialSitting[];
  /** Upcoming sittings before these whose window is not confirmed: their registration may come first. */
  unconfirmed: OfficialSitting[];
}

/** `exam` narrows to one exam, `date` to one sitting; without them both SIP exams count. */
export function nextSipWindow({ now = new Date(), exam, date }: { now?: Date; exam?: SipKey; date?: string } = {}, rows: readonly CalendarRow[] = calendarRows()): SipWindow | null {
  const asked = rows.filter(({ sitting }) => isSipKey(sitting.exam_key) && (!exam || sitting.exam_key === exam) && (!date || sitting.date === date));
  const open = asked.flatMap(({ sitting, registrationOpens: opens, registrationCloses: closes }) => {
    if (!opens || !closes) return [];
    const state = rowWindowState(sitting, now);
    return state && state !== "closed" ? [{ sitting, opens, closes, state }] : [];
  }).sort((a, b) => a.closes.localeCompare(b.closes) || a.sitting.date.localeCompare(b.sitting.date));
  const first = open[0];
  if (!first) return null;
  const { opens, closes, state } = first;
  const unconfirmed = asked.filter((r) => !r.windowConfirmed && r.sitting.date >= viennaToday(now) && r.sitting.date < first.sitting.date).map((r) => r.sitting);
  return { opens, closes, state, sourceUrl: first.sitting.source_url, sittings: open.filter((r) => r.opens === opens && r.closes === closes).map((r) => r.sitting), unconfirmed };
}
