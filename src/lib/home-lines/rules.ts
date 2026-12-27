/**
 * Show rules of the four Home lines (a-home-lines-1224, HOME_LINE_*_ENABLED,
 * default OFF): which approved line is due for a learner who named a February
 * 2027 sitting. Windows are Vienna days computed from OFFICIAL_SITTINGS, never
 * typed: g1 until the i-med registration closes, g2 while the SIP registration
 * is open, h1 from the day after the i-med close, h3 for paid access whenever
 * no earlier line is due. Every line ends on the Sunday before the sitting
 * week. A row that is unconfirmed or incomplete shows nothing. Pure.
 */
import {
  OFFICIAL_SITTINGS,
  hasOfficialWindowStarted,
  isOfficialWindowOpen,
  viennaToday,
  type OfficialSitting,
} from "@/lib/exam-dates";
import { addDays, resolveNamedSitting, weekStart, type NamedSitting } from "@/lib/journey/moments";
import { HOME_LINE_IDS, type HomeLineId } from "./ids";

export { HOME_LINE_IDS, type HomeLineId };

/** The approval covers sittings of this month only. */
export const HOME_LINE_MONTH = "2027-02";
const INNSBRUCK_LABEL = "Stichprobentest Innsbruck";
const INNSBRUCK_PUBLISHER = "Medizinische Universität Innsbruck";
const MERKBLATT_PUBLISHER = "MedUni Wien";

export interface HomeLinePlan {
  line: HomeLineId;
  /** pro and free only for h1. */
  variant: "all" | "pro" | "free";
  /** The row that governs the window. */
  row: OfficialSitting;
  /** g1 only: the MedUni Wien filing cutoff of the same sitting, shown even when past. */
  merkblatt: OfficialSitting | null;
}

export interface HomeLineInput {
  now: Date;
  /** users.exam_date. */
  examDate: string | null;
  /** users.active_exam. */
  activeExam: string | null;
  hasAccess: boolean;
  enabled: readonly HomeLineId[];
}

function usable(row: OfficialSitting | undefined): row is OfficialSitting {
  return Boolean(row && !row.window_unconfirmed && row.date && row.registration_closes && row.source_url.startsWith("https://"));
}

/** The one row that governs the named sitting's lines, or null when the lines do not cover it. */
function governingRow(named: NamedSitting): OfficialSitting | null {
  if (named.exam_keys.length !== 1) return null;
  const key = named.exam_keys[0];
  const row = key === "stichprobentest"
    ? named.rows.find((r) => r.deadline_type === "registration" && r.publisher === INNSBRUCK_PUBLISHER && r.learner_label.de === INNSBRUCK_LABEL)
    : key === "sip4a" || key === "sip5a" ? named.rows[0] : undefined;
  return usable(row) && row.date.startsWith(HOME_LINE_MONTH) ? row : null;
}

export function planHomeLine(
  input: HomeLineInput,
  sittings: readonly OfficialSitting[] = OFFICIAL_SITTINGS,
): HomeLinePlan | null {
  const { now, enabled, hasAccess } = input;
  if (enabled.length === 0) return null;
  const named = resolveNamedSitting({ examDate: input.examDate, activeExam: input.activeExam }, now, sittings);
  const row = named && governingRow(named);
  if (!row) return null;
  const today = viennaToday(now);
  // The rule's own sitting-week stop: the queue pauses promotion only while MOMENTS_ENABLED is on.
  if (today > addDays(weekStart(row.date), -1)) return null;

  const stp = row.exam_key === "stichprobentest";
  const plans: Record<HomeLineId, () => HomeLinePlan | null> = {
    g1: () => {
      const merkblatt = named.rows.find((r) => r.deadline_type === "filing_cutoff" && r.publisher === MERKBLATT_PUBLISHER);
      return stp && isOfficialWindowOpen(row, now) && usable(merkblatt) ? { line: "g1", variant: "all", row, merkblatt } : null;
    },
    g2: () => (!stp && row.registration_opens && hasOfficialWindowStarted(row, now) && isOfficialWindowOpen(row, now)
      ? { line: "g2", variant: "all", row, merkblatt: null } : null),
    h1: () => (stp && today > row.registration_closes!
      ? { line: "h1", variant: hasAccess ? "pro" : "free", row, merkblatt: null } : null),
    h3: () => (hasAccess ? { line: "h3", variant: "all", row, merkblatt: null } : null),
  };
  // The first enabled line that is due wins.
  for (const id of HOME_LINE_IDS) {
    const plan = enabled.includes(id) ? plans[id]() : null;
    if (plan) return plan;
  }
  return null;
}
