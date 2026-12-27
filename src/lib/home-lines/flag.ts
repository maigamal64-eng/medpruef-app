/**
 * Switches of the four Home lines (a-home-lines-1224, all default OFF). Only
 * the literal "true" turns a line on, and only while HOME_LINES_READ_ON (the
 * day the three official pages were last read and found unchanged) is at most
 * 31 Vienna days old, the monthly re-check rule of exam-dates.ts. Runtime env,
 * reported to the client by /api/auth/me so nothing renders while it is off.
 * Pure.
 */
import { daysUntilViennaDate } from "@/lib/exam-dates";
import { addDays, isoDayOf } from "@/lib/journey/moments";
import { HOME_LINE_IDS, type HomeLineId } from "./rules";

export const READ_MAX_AGE_DAYS = 31;

type Env = Record<string, string | undefined>;

const FLAG: Record<HomeLineId, string> = {
  g1: "HOME_LINE_G1_ENABLED",
  g2: "HOME_LINE_G2_ENABLED",
  h1: "HOME_LINE_H1_ENABLED",
  h3: "HOME_LINE_H3_ENABLED",
};

function readIsFresh(readOn: string | undefined, now: Date): boolean {
  // Exactly YYYY-MM-DD, and a day that exists.
  if (!readOn || isoDayOf(readOn) !== readOn || Number.isNaN(Date.parse(readOn)) || addDays(readOn, 0) !== readOn) return false;
  const age = -daysUntilViennaDate(readOn, now);
  return age >= 0 && age <= READ_MAX_AGE_DAYS;
}

export function enabledHomeLines(env: Env = process.env, now: Date = new Date()): HomeLineId[] {
  if (!readIsFresh(env.HOME_LINES_READ_ON, now)) return [];
  return HOME_LINE_IDS.filter((id) => env[FLAG[id]] === "true");
}
