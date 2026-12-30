import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-guard";
import { getServiceClient } from "@/lib/supabase";
import { checkRateLimit, rateKey } from "@/lib/rate-limit";
import { accountSuppressed } from "@/lib/intercom/email-reach";
import { addressProven, marketingConsentEnabled } from "@/lib/marketing-consent";
import { ASK_CLOSED_EVENT, ASK_MIN_ANSWERED, ASK_SHOWN_EVENT, askHistory, type AskEvent, type AskPhase } from "@/lib/marketing-consent/ask";

// a-optin-live-0102: may Home ask this learner about news by email now?
// Only a confirmed address: a yes on any other cannot be used, and an account
// older than 7 days has no way left to confirm it.
// GET {ask}: writes nothing. POST {action:"shown"}: the card is
// about to render; the same check again, one row per showing, and the card
// renders only on {ask:true}. POST {action:"closed"}: ends the showing. The
// answer itself is PATCH /api/user/marketing-consent {optIn, source:"home"}.
// Switch off: {ask:false} with no read. Any failed read: {ask:false}.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
type Db = ReturnType<typeof getServiceClient>;

async function phaseOf(sb: Db, userId: string, now: Date): Promise<AskPhase> {
  const { data, error } = await sb.from("user_events").select("event_type, created_at").eq("user_id", userId)
    .in("event_type", [ASK_SHOWN_EVENT, ASK_CLOSED_EVENT]).order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error("ask history unreadable");
  return askHistory((data ?? []) as AskEvent[], now);
}

/** The phase of a learner who may be asked, else null. Cheapest reads first; every failed read throws. */
async function candidate(sb: Db, userId: string, now: Date): Promise<"start" | "running" | null> {
  const user = await sb.from("users").select("email, email_verified_at, email_status, marketing_opt_in, marketing_consent_at").eq("id", userId).maybeSingle();
  if (user.error) throw new Error("consent unreadable");
  const u = user.data as { email: string | null; email_status: string | null; marketing_opt_in: boolean | null; marketing_consent_at: string | null } | null;
  if (!u?.email || !addressProven(u) || u.marketing_opt_in !== false || u.marketing_consent_at) return null;
  const answers = await sb.from("user_gamification").select("total_questions_answered").eq("user_id", userId).maybeSingle();
  if (answers.error) throw new Error("answers unreadable");
  if (!(Number(answers.data?.total_questions_answered) >= ASK_MIN_ANSWERED)) return null;
  const phase = await phaseOf(sb, userId, now);
  if (phase !== "start" && phase !== "running") return null;
  if (await accountSuppressed(sb, userId, u.email)) return null;
  return phase;
}

export async function GET(req: NextRequest) {
  if (!marketingConsentEnabled()) return json({ ask: false });
  const guard = await requireUser(req);
  if ("error" in guard) return guard.error;
  try {
    return json({ ask: (await candidate(getServiceClient(), guard.userId, new Date())) !== null });
  } catch {
    return json({ ask: false });
  }
}

export async function POST(req: NextRequest) {
  if (!marketingConsentEnabled()) return json({ ask: false });
  const guard = await requireUser(req);
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
  const action = body?.action;
  if (action !== "shown" && action !== "closed") return json({ error: "action must be shown or closed" }, 400);
  if (!checkRateLimit({ key: rateKey("marketing-consent-ask", guard.userId), limit: 30, windowMs: 60 * 60_000 }).allowed) return json({ error: "rate_limited" }, 429);
  const sb = getServiceClient();
  const now = new Date();
  // Written directly, also while analytics writes are paused: the limit of two showings reads these rows.
  const store = async (event_type: string) => {
    const { error } = await sb.from("user_events").insert({ user_id: guard.userId, event_type, event_data: { surface: "home" } });
    if (error) throw new Error("ask event not stored");
  };
  try {
    if (action === "closed") {
      if ((await phaseOf(sb, guard.userId, now)) === "running") await store(ASK_CLOSED_EVENT);
      return json({ ask: false });
    }
    const phase = await candidate(sb, guard.userId, now);
    if (!phase) return json({ ask: false });
    if (phase === "start") await store(ASK_SHOWN_EVENT);
    return json({ ask: true });
  } catch {
    return json({ ask: false });
  }
}
