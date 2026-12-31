/**
 * The account read behind the line after the steps to cancel
 * (a-near-exam-pass-0102). Called by /api/user/subscription only while the
 * switch is on, with the billing state that route has already read: one users
 * read, no second provider read. A failure means no line, never a failed card.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { captureServerError } from "@/lib/sentry-capture";
import { pricingV2Enabled } from "@/lib/pricing-v2/flag";
import { v2Readiness } from "@/lib/pricing-v2/readiness";
import type { RenewalDetail } from "@/lib/renewal-state";
import type { NearExamLang } from "./copy";
import { nearExamCancelLine, runningAccessEnd, type RunningPlan } from "./rules";

export async function loadNearExamCancelLine(sb: SupabaseClient, userId: string, plan: RunningPlan, renewal: RenewalDetail): Promise<Record<NearExamLang, string> | null> {
  try {
    const accessEndsAt = runningAccessEnd(plan, { state: renewal.state, renewing: renewal.renewing.length, unknownRows: renewal.unknownRows });
    if (!accessEndsAt) return null;
    const { data, error } = await sb.from("users").select("active_exam, exam_date").eq("id", userId).maybeSingle();
    if (error) throw error;
    const row = data as { active_exam: string | null; exam_date: string | null } | null;
    return nearExamCancelLine({ now: new Date(), bank: row?.active_exam ?? null, examDate: row?.exam_date ?? null, accessEndsAt, v2: pricingV2Enabled(), ready: v2Readiness() });
  } catch (err) {
    captureServerError(err, { route: "/api/user/subscription", userId, step: "near_exam_cancel_line" });
    return null;
  }
}
