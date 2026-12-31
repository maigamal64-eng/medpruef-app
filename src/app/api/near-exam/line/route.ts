import { NextRequest, NextResponse } from "next/server";
import { isPaidAccess, requireUser } from "@/lib/auth-guard";
import { getServiceClient } from "@/lib/supabase";
import { withDbUnavailable } from "@/lib/db-unavailable-route";
import { captureServerError } from "@/lib/sentry-capture";
import { nearExamLineEnabled } from "@/lib/near-exam/flag";
import { NEAR_EXAM_NONE, isNearExamGate } from "@/lib/near-exam/contract";
import { nearExamLine, type NearExamInput } from "@/lib/near-exam/rules";
import { pricingV2Enabled } from "@/lib/pricing-v2/flag";
import { isReturningPayer, returningPricesEnabled } from "@/lib/pricing-v2/returning-payer";
import { halfYearGuardLive, v2Readiness } from "@/lib/pricing-v2/readiness";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const HEADERS = { "Cache-Control": "private, no-store" };

/** The account books only the current plans. Not proven (a failed read) counts as no. */
async function onlyCurrentPlans(userId: string): Promise<boolean> {
  if (!returningPricesEnabled()) return true;
  try {
    return !(await isReturningPayer(getServiceClient(), userId));
  } catch (err) {
    captureServerError(err, { route: "/api/near-exam/line", phase: "returning" });
    return false;
  }
}

/**
 * GET /api/near-exam/line?gate=&bank=&lang= (a-near-exam-pass-0102): the
 * learner's own sitting and the plans up to it for the question limit and the
 * mock-exam wall. Answers only for the caller's own account and only for a
 * learner without paid access. Off (NEAR_EXAM_LINE_ENABLED unset):
 * { state: "none" } before any session check or database read.
 */
async function handleGET(req: NextRequest) {
  const none = () => NextResponse.json(NEAR_EXAM_NONE, { headers: HEADERS });
  if (!nearExamLineEnabled()) return none();
  const guard = await requireUser(req);
  if ("error" in guard) return guard.error;
  if (isPaidAccess(guard)) return none();
  const params = req.nextUrl.searchParams;
  const gate = params.get("gate");
  if (!isNearExamGate(gate)) return none();
  try {
    const { data, error } = await getServiceClient().from("users").select("exam_date").eq("id", guard.userId).maybeSingle();
    if (error) throw error;
    // Without the row nobody knows whether a date is saved: do not ask for one.
    if (!data) return none();
    const input: NearExamInput = {
      now: new Date(),
      lang: params.get("lang") ?? "en",
      gate,
      bank: params.get("bank"),
      examDate: typeof data.exam_date === "string" ? data.exam_date : null,
      v2: pricingV2Enabled(),
      guard: halfYearGuardLive(),
      ready: v2Readiness(),
      onlyCurrentPlans: false,
    };
    const line = nearExamLine(input);
    // Only the sentence for a far sitting speaks of the lowest cost, so only then is the payment history read.
    if (line.state === "sitting" && line.days === "90+" && (await onlyCurrentPlans(guard.userId))) {
      return NextResponse.json(nearExamLine({ ...input, onlyCurrentPlans: true }), { headers: HEADERS });
    }
    return NextResponse.json(line, { headers: HEADERS });
  } catch (err) {
    captureServerError(err, { route: "/api/near-exam/line", phase: "read" });
    // Fail quiet: the wall keeps today's lines.
    return none();
  }
}

export const GET = withDbUnavailable(handleGET);
