import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { analyticsWritesDisabled } from "@/lib/supabase-resilience";
import { callerIp, checkRateLimit, rateKey } from "@/lib/rate-limit";
import { normalizeTrackedPath } from "@/lib/telemetry-normalize";
import { FUNNEL_EVENTS, sanitizeEventData, uaClass } from "@/lib/analytics-events";
import { codeAtSignupServerEnabled, normalizeTypedCode } from "@/lib/code-entry";
import { partnerKitEnabled } from "@/lib/partner-kit";
import { publicSelftestEnabled } from "@/lib/public-selftest/flag";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// UX-GLOBAL-32: the anonymous funnel accepts only its part of the one allowlist.
const EVENTS = new Set<string>(FUNNEL_EVENTS);
const ATTRIBUTION_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "rdt_cid"] as const;

function stringValue(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

function cleanObject(value: unknown, allowed: readonly string[], max: number): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  return Object.fromEntries(
    allowed.flatMap((key) => {
      const clean = stringValue(raw[key], max);
      return clean ? [[key, clean]] : [];
    }),
  );
}

/**
 * Per-IP ceiling (a20, ADM-18 A). A visitor's funnel is a handful of events;
 * 60 a minute caps a script without touching real sessions. Over the ceiling
 * the event is dropped silently (204, like the analytics kill switch). The IP
 * is only an in-memory bucket key, it is never stored.
 */
const FUNNEL_EVENT_LIMIT = { limit: 60, windowMs: 60_000 } as const;

export async function POST(req: NextRequest) {
  if (analyticsWritesDisabled()) return new NextResponse(null, { status: 204 });
  if (!checkRateLimit({ key: rateKey("funnel-events", callerIp(req)), ...FUNNEL_EVENT_LIMIT }).allowed) {
    return new NextResponse(null, { status: 204 });
  }
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const sessionId = stringValue(body.sessionId, 80);
    const eventName = stringValue(body.eventName, 40);
    const path = normalizeTrackedPath(body.path);
    if (!sessionId || !eventName || !path || !EVENTS.has(eventName)) {
      return NextResponse.json({ error: "Invalid funnel event" }, { status: 400 });
    }

    // a-code-front-door: the entry event exists only while the feature is on, and its code must be code-shaped.
    // a-exam-calendar-feed's kind and the typed code both stay subject to the per-event allowlist in sanitizeEventData.
    if (eventName === "code_entered_pre_signup" && !codeAtSignupServerEnabled()) return new NextResponse(null, { status: 204 });
    // a-partner-kit: the partner events exist only while the kit is on.
    if (eventName.startsWith("partner_") && !partnerKitEnabled()) return new NextResponse(null, { status: 204 });
    // a-release-int-6 (reviewer P3): the self-check events likewise only while PUBLIC_SELFTEST_ENABLED is on.
    if (eventName.startsWith("selftest_") && !publicSelftestEnabled()) return new NextResponse(null, { status: 204 });
    // a-de-kp-surface-1112: the Germany surface events only while DE_KP_ENABLED is on (read inline, no import from src/lib/de-kp).
    if (eventName.startsWith("de_kp_") && process.env.DE_KP_ENABLED !== "true") return new NextResponse(null, { status: 204 });
    const rawData = cleanObject(body.eventData, ["lang", "source", "cta", "exam", "tier", "value", "surface", "slot", "intent", "kind", "code", "bucket", "sitting", "utm_source", "utm_campaign", "profession"], 120);
    if (eventName === "code_entered_pre_signup") {
      const typed = normalizeTypedCode(rawData.code);
      if (typed) rawData.code = typed.toLowerCase(); else delete rawData.code;
    }
    const eventData = sanitizeEventData(eventName, rawData);
    const agentClass = uaClass(req.headers.get("user-agent"));
    const attribution = cleanObject(body.attribution, ATTRIBUTION_KEYS, 200);
    const lang = stringValue(body.lang, 24);
    const device = body.device === "mobile" || body.device === "desktop" ? body.device : null;

    // user_activity_log already has a nullable user_id and is the existing
    // service-side activity stream. Using it avoids a deploy-time dependency
    // on a new migration while keeping anonymous funnel rows separate from
    // third-party analytics and free of identity fields.
    await getServiceClient().from("user_activity_log").insert({
      user_id: null,
      session_id: sessionId,
      event_type: `funnel_${eventName}`,
      page: path,
      action: eventName,
      metadata: { ...eventData, attribution, lang, device, anonymous: true, ...(agentClass !== "browser" ? { ua_class: agentClass } : {}) },
    });
    return new NextResponse(null, { status: 204 });
  } catch {
    return new NextResponse(null, { status: 204 });
  }
}
