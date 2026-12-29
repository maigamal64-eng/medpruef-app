import { OFFICIAL_SITTINGS, type OfficialSitting } from "@/lib/exam-dates";

/**
 * The hold for a window the official page does not state clearly
 * (window_unconfirmed). No real row carries it since the 10 Mar 2027 SIP window
 * was confirmed on 2026-12-28, so these tests flag that sitting themselves.
 */
const held = (s: OfficialSitting) => s.date === "2027-03-10" && (s.exam_key === "sip4a" || s.exam_key === "sip5a");

/** The calendar with both 10 Mar 2027 SIP windows flagged, for code that takes the rows. */
export const HELD_SITTINGS: readonly OfficialSitting[] = OFFICIAL_SITTINGS.map((s) => (held(s) ? { ...s, window_unconfirmed: true } : s));

/** Flags the same rows on the live list, for code that reads it itself. Call the returned undo in finally. */
export function holdMarchWindow(): () => void {
  const before = OFFICIAL_SITTINGS.filter(held).map((row) => [row, { ...row }] as const);
  for (const [row] of before) row.window_unconfirmed = true;
  return () => { for (const [row, copy] of before) if (!("window_unconfirmed" in copy)) delete row.window_unconfirmed; };
}
