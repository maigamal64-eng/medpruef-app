import { NextResponse, type NextRequest } from "next/server";
import { flag } from "@/lib/admin/flags";
import { requireUser, resolveOptionalUser } from "@/lib/auth-guard";
import { withDbUnavailable } from "@/lib/db-unavailable-route";
import { audienceOf } from "@/lib/entitlements";
import { MOCK_DOOR_FLAG_KEY, bankHasMockExam, decideMockDoor, mayOfferMockDoor, type MockDoorEvent } from "@/lib/mock-door/decide";
import { MOCK_DOOR_ANSWERS, MOCK_DOOR_CLOSE_EVENT, MOCK_DOOR_OPEN_EVENT, MOCK_DOOR_SHOWN_EVENT, type MockDoorAnswer } from "@/lib/mock-door/rules";
import { captureServerError } from "@/lib/sentry-capture";
import { getServiceClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

const reply = (answer: MockDoorAnswer) => NextResponse.json(answer, { headers: { "cache-control": "private, no-store" } });

/**
 * GET /api/mock-door?bank= (a-mock-door-1227): may the quiz name the mock exam to this
 * learner now? Writes nothing. With the row `mock_door` absent or off: {state:"off"} before
 * any account read. Ten saved answers are counted in answer_history, an earlier open or
 * close in user_events (written by the tracker). A failed read is an error, never an offer.
 */
export const GET = withDbUnavailable(async (req: NextRequest) => {
  const bank = req.nextUrl.searchParams.get("bank") ?? "";
  const signedUser = resolveOptionalUser(req);
  if (!signedUser || !bankHasMockExam(bank) || !(await flag(MOCK_DOOR_FLAG_KEY, signedUser))) return reply({ state: "off" });
  const guard = await requireUser(req);
  if ("error" in guard) return guard.error;
  const audience = audienceOf({ signedIn: true, role: guard.role, tier: guard.tier, tierExpiresAt: guard.tierExpiresAt });
  if (!mayOfferMockDoor(audience)) return reply({ state: "off" });
  try {
    const sb = getServiceClient();
    const [answers, events] = await Promise.all([
      sb.from("answer_history").select("id, questions!inner(exam_type)").eq("user_id", guard.userId).eq("questions.exam_type", bank).limit(MOCK_DOOR_ANSWERS),
      sb.from("user_events").select("event_type, event_data").eq("user_id", guard.userId)
        .in("event_type", [MOCK_DOOR_SHOWN_EVENT, MOCK_DOOR_OPEN_EVENT, MOCK_DOOR_CLOSE_EVENT]).order("created_at", { ascending: false }).limit(50),
    ]);
    if (answers.error) throw answers.error;
    if (events.error) throw events.error;
    const rows = (events.data ?? []) as Array<{ event_type: string; event_data: { exam?: unknown; place?: unknown } | null }>;
    return reply(decideMockDoor({
      flagOn: true,
      audience,
      bank,
      saved: (answers.data ?? []).length,
      events: rows.map((r): MockDoorEvent => ({
        type: r.event_type,
        exam: typeof r.event_data?.exam === "string" ? r.event_data.exam : null,
        place: typeof r.event_data?.place === "string" ? r.event_data.place : null,
      })),
    }));
  } catch (err) {
    captureServerError(err, { route: "/api/mock-door", phase: "read" });
    return NextResponse.json({ error: "Lookup failed" }, { status: 500 });
  }
});
