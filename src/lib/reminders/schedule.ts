import { OFFICIAL_SITTINGS, viennaStamp, type OfficialExamKey } from "@/lib/exam-dates";
import { optInDeadlineSchedule } from "@/lib/journey/moments";

/**
 * Before a-journey-engine the sender mailed T-14/7/3/1. The approved rule
 * (growth plan LP5, decision d5-flags) is at most two dated mails per
 * deadline to confirmed opt-ins, the first no earlier than 2 Dec 2026, the
 * second two days before the close: optInDeadlineSchedule owns it.
 */
export const REMINDER_OFFSETS = [14, 7, 3, 1] as const;

/**
 * Sittings whose window must not be mailed although the calendar row is not
 * (yet) flagged window_unconfirmed. Empty today: the 10 Mar 2027 SIP window was
 * confirmed on the official page on 2026-12-28. Never infer a window.
 */
export const UNCONFIRMED_WINDOWS: ReadonlyArray<{ exam_key: OfficialExamKey; date: string }> = [];

/**
 * The deadline mails due today for a subscription's exam (bank key or "all").
 * Registration deadlines only, never the Stichprobentest (signup has no
 * filing university, so no STP deadline is chosen silently), never an
 * unconfirmed window, only while the window is open. `offset` is the Vienna
 * days to the close on the send day; the send ledger keys on it, so a source
 * wording or deadline correction never resets a sent mail (sittingKey has no
 * close date or publisher).
 */
export function reminderSchedule(exam: string, now: Date, sittings = OFFICIAL_SITTINGS, unconfirmed = UNCONFIRMED_WINDOWS) {
  return optInDeadlineSchedule(exam, now, sittings, unconfirmed);
}

/** a30: the learner chooses the Vienna hour (06..22, default 09, as b19). */
export const STUDY_NUDGE_HOURS = { min: 6, max: 22, fallback: 9 } as const;
export function viennaHour(now: Date): number {
  return Number(viennaStamp(now).slice(11, 13));
}
export function isStudyNudgeHour(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= STUDY_NUDGE_HOURS.min && (value as number) <= STUDY_NUDGE_HOURS.max;
}
export function studyNudgeWindow(now: Date, hour: number = STUDY_NUDGE_HOURS.fallback): boolean {
  return viennaHour(now) === hour;
}
