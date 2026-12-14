/**
 * a-explain-button-1214 (SPEC R1): the server-read switch of the "Frage erklären" button.
 *
 * On for a user when the DB flag `explain_button` is on for them (admin flags page, 60 s cache,
 * absent row = off) OR their id is in the server env EXPLAIN_BUTTON_STAFF_IDS (comma list of exact
 * ids, absent = empty), AND the mentor masters are on (AI_FEATURES_ENABLED, MENTOR_ENABLED, DB flag
 * `mentor`), the same masters the availability gate reads. A breaker pause or a missing credit lot
 * does not turn it off (the sheet explains those). Any failed read is off (fail closed = today's card).
 * The staff list never leaves the server: callers get the boolean only.
 */
import { flag as readFlag } from "@/lib/admin/flags";
import { MENTOR_DB_FLAG_KEY, readMentorConfig, type MentorConfig } from "./config";

export const EXPLAIN_BUTTON_FLAG_KEY = "explain_button";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Exact user ids from the staff env (trimmed, lower case); anything that is not an id is dropped. */
export function explainButtonStaffIds(raw: string | undefined): ReadonlySet<string> {
  return new Set((raw ?? "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => UUID.test(s)));
}

export interface ExplainButtonDeps {
  config?: Pick<MentorConfig, "aiFeaturesEnabled" | "enabled">;
  flag?: (key: string, userId: string) => Promise<boolean>;
  /** The raw EXPLAIN_BUTTON_STAFF_IDS value. */
  staffIds?: string;
}

export async function explainButtonOn(userId: string, deps: ExplainButtonDeps = {}): Promise<boolean> {
  try {
    const config = deps.config ?? readMentorConfig();
    if (!config.aiFeaturesEnabled || !config.enabled) return false;
    const flag = deps.flag ?? ((key: string, id: string) => readFlag(key, id, { throwOnError: true }));
    if (!(await flag(MENTOR_DB_FLAG_KEY, userId))) return false;
    const staff = "staffIds" in deps ? deps.staffIds : process.env.EXPLAIN_BUTTON_STAFF_IDS;
    if (explainButtonStaffIds(staff).has(userId.toLowerCase())) return true;
    return await flag(EXPLAIN_BUTTON_FLAG_KEY, userId);
  } catch {
    return false;
  }
}
