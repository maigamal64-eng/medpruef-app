import { NextResponse, type NextRequest } from "next/server";
import { isPaidAccess, requireUser, resolveOptionalUser } from "@/lib/auth-guard";
import type { AiHelpStart } from "@/lib/ai-help/contract";
import { aiHelpFlagOn } from "@/lib/ai-help/flags";
import { readLastWrong } from "@/lib/ai-help/last-wrong";
import { isBankExam } from "@/lib/mentor/v2/learner-context";
import { getServiceClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * GET /api/ai-help/start (assistant-1225, SPEC section 5): { lastWrong, exam } for the signed-in caller:
 * the first starter of the mentor's own page, and the exam its topic and date starters are for (from the
 * guard's own account read). Switch `mentor_start_v3` off, signed out, nothing to explain or any error:
 * lastWrong null (the page then simply has one starter less).
 */
export async function GET(req: NextRequest) {
  const body: AiHelpStart = { lastWrong: null, exam: null };
  try {
    const sessionUser = resolveOptionalUser(req);
    if (sessionUser && (await aiHelpFlagOn("start", sessionUser))) {
      const guard = await requireUser(req);
      if (!("error" in guard)) {
        const exam = guard.profile?.activeExam;
        if (isBankExam(exam)) body.exam = exam;
        body.lastWrong = await readLastWrong(getServiceClient(), guard.userId, isPaidAccess(guard));
      }
    }
  } catch { /* one starter less */ }
  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
}
