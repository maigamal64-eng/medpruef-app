/**
 * a-pass-first-1119: the plan ORDER for a learner whose sitting is near.
 *
 * A sitting that starts less than NEAR_SITTING_DAYS Vienna days after today
 * puts the Sitting Pass card first in the plan list. That is the whole
 * change: sittingFit().recommended, the "fits your exam" highlight, every
 * plan's total and the checkout confirm step stay as fit.ts and the page
 * decide them. No sitting known (or a sitting already started or past):
 * V2_PLAN_ORDER unchanged.
 *
 * Pure, client-safe. `sittingDistanceDays` is also the proof datum written
 * with every pricing view and checkout start (see `viewMetadata`).
 */
import { V2_PLAN_ORDER, isV2Tier, type V2Tier } from "./offer";

export const NEAR_SITTING_DAYS = 35;
const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Today's calendar day in Europe/Vienna as an ISO day. */
export function viennaToday(now: Date): string {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Vienna", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Whole Vienna days from today to the sitting's first day; null when no valid sitting date. Negative: already started. */
export function sittingDistanceDays(sittingDate: string | null | undefined, now: Date): number | null {
  if (typeof sittingDate !== "string") return null;
  const day = sittingDate.slice(0, 10);
  if (!ISO_DAY.test(day) || !Number.isFinite(Date.parse(`${day}T00:00:00Z`))) return null;
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${viennaToday(now)}T00:00:00Z`)) / DAY_MS);
}

/** A sitting that has not started and starts under 35 days from today. */
export function isNearSitting(distanceDays: number | null): boolean {
  return distanceDays !== null && distanceDays >= 0 && distanceDays < NEAR_SITTING_DAYS;
}

/**
 * V2_PLAN_ORDER, with the Sitting Pass moved to the front for a near sitting.
 * Nothing else moves. A pass the page cannot sell yet (readiness) stays put.
 */
export function planOrderFor(distanceDays: number | null, passReady = true): readonly V2Tier[] {
  if (!isNearSitting(distanceDays) || !passReady) return V2_PLAN_ORDER;
  return ["sitting_pass", ...V2_PLAN_ORDER.filter((t) => t !== "sitting_pass")];
}

/** Proof data: the sitting distance (or null) and the plan shown first. Counts only. */
export interface PlanViewMeta {
  sitting_days: number | null;
  first_tier: V2Tier;
}

export function viewMetadata(distanceDays: number | null, passReady = true): PlanViewMeta {
  return { sitting_days: distanceDays, first_tier: planOrderFor(distanceDays, passReady)[0] };
}

/** Server side: keep the client's view data only when it is well formed (integer days in a sane range, a v2 plan key). Else nothing. */
export function parseViewMeta(value: unknown): Partial<PlanViewMeta> {
  if (!value || typeof value !== "object") return {};
  const v = value as Record<string, unknown>;
  const out: Partial<PlanViewMeta> = {};
  if (v.sitting_days === null) out.sitting_days = null;
  else if (typeof v.sitting_days === "number" && Number.isInteger(v.sitting_days) && v.sitting_days >= -366 && v.sitting_days <= 1100) out.sitting_days = v.sitting_days;
  if (isV2Tier(v.first_tier)) out.first_tier = v.first_tier;
  return out;
}
