import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-guard";
import { getServiceClient } from "@/lib/supabase";
import { checkRateLimit, rateKey } from "@/lib/rate-limit";
import { afterResponse } from "@/lib/after-response";
import { marketingConsentEnabled, parseOptIn, readMarketingConsent, setMarketingConsent } from "@/lib/marketing-consent";
import { marketingAllowedNow } from "@/lib/marketing-consent/senders";
import { liftIntercomUnsubscribe, newsBlocked, restoreIntercomUnsubscribe } from "@/lib/marketing-consent/unblock";
import { mirrorMarketingConsent } from "@/lib/intercom/marketing-subscription";

// a-intercom-marketing-consent: the signed-in learner's own marketing opt-in.
// GET: flag on = the state; flag off = {available:false} unless the learner is
// still opted in (then only withdrawal is offered). PATCH {optIn}: flag off
// accepts only false. The address is never returned; hasEmail says whether
// one exists. Before the migration every read fails and the card stays away.
// a-optin-live-0102: source "home" names the Home question (default
// "settings"), a yes lifts the block an earlier Intercom unsubscribe left and a
// no puts it back. Both answers say what the learner should know: blocked (the
// do-not-email list holds the address despite the yes; null = unreadable) and reminderPaused (a
// study reminder is on, but goes out only with the opt-in on a confirmed address).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

const noStore = { "Cache-Control": "no-store" };
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: noStore });
const unavailable = () => json({ available: false });
const failed = () => NextResponse.json({ error: "Could not save; please retry" }, { status: 503, headers: { ...noStore, "Retry-After": "15" } });

async function consequences(sb: ReturnType<typeof getServiceClient>, userId: string, optIn: boolean): Promise<{ blocked: boolean | null; reminderPaused: boolean }> {
  const blocked = optIn && (await newsBlocked(sb, userId));
  if (process.env.STUDY_NUDGE_ENABLED !== "true") return { blocked, reminderPaused: false };
  const { data } = await sb.from("study_nudge_prefs").select("opt_in").eq("user_id", userId).maybeSingle();
  return { blocked, reminderPaused: data?.opt_in === true && (await marketingAllowedNow(sb, userId)) === false };
}

export async function GET(req: NextRequest) {
  const guard = await requireUser(req);
  if ("error" in guard) return guard.error;
  const enabled = marketingConsentEnabled();
  const sb = getServiceClient();
  let state;
  try {
    state = await readMarketingConsent(sb, guard.userId);
  } catch {
    return unavailable();
  }
  if (!state || (!enabled && !state.optIn)) return unavailable();
  return json({ available: true, canOptIn: enabled, optIn: state.optIn, consentAt: state.consentAt, hasEmail: state.hasEmail, addressProven: state.addressProven, ...(await consequences(sb, guard.userId, state.optIn)) });
}

export async function PATCH(req: NextRequest) {
  const guard = await requireUser(req);
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { optIn?: unknown; source?: unknown } | null;
  const optIn = parseOptIn(body?.optIn);
  if (optIn === null) return json({ error: "optIn must be true or false" }, 400);
  const source = body?.source === undefined ? "settings" : body.source;
  if (source !== "settings" && source !== "home") return json({ error: "unknown source" }, 400);
  if (optIn && !marketingConsentEnabled()) return unavailable();
  if (!checkRateLimit({ key: rateKey("marketing-consent", guard.userId), limit: 10, windowMs: 10 * 60_000 }).allowed) {
    return json({ error: "rate_limited" }, 429);
  }
  const sb = getServiceClient();
  if (optIn) {
    // A tick needs an address to send to; a withdrawal never does.
    let state;
    try {
      state = await readMarketingConsent(sb, guard.userId);
    } catch {
      return failed();
    }
    if (!state) return json({ error: "not_found" }, 404);
    if (!state.hasEmail) return json({ error: "no_email" }, 409);
  }
  const result = await setMarketingConsent(sb, guard.userId, optIn, source);
  if (!result.ok) return result.reason === "not_found" ? json({ error: "not_found" }, 404) : failed();
  // Before the answer: "saved" is only true for a learner this yes unblocked. Never fails the save.
  if (optIn) await liftIntercomUnsubscribe(sb, guard.userId);
  else await restoreIntercomUnsubscribe(sb, guard.userId);
  if (result.changed) {
    const userId = guard.userId;
    await afterResponse("marketing-consent-mirror", async () => {
      await mirrorMarketingConsent(getServiceClient(), userId);
    });
  }
  return json({ available: true, canOptIn: marketingConsentEnabled(), optIn: result.state.optIn, consentAt: result.state.consentAt, changed: result.changed, ...(await consequences(sb, guard.userId, result.state.optIn)) });
}
