import { NextResponse, type NextRequest } from "next/server";
import { flag } from "@/lib/admin/flags";
import { requireUser, resolveOptionalUser } from "@/lib/auth-guard";
import { AI_HELP_OFF, type AiHelpSwitches } from "@/lib/ai-help/contract";
import { aiHelpFlagOn } from "@/lib/ai-help/flags";
import { readAiHelpWay } from "@/lib/ai-help/way";
import { readMentorConfig } from "@/lib/mentor/config";
import { resolveMentorServices } from "@/lib/mentor/guard";
import { freshMessageAdmissionMicro } from "@/lib/mentor/turn";
import { getServiceClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

async function read(req: NextRequest): Promise<AiHelpSwitches> {
  const sessionUser = resolveOptionalUser(req);
  if (!sessionUser) return AI_HELP_OFF;
  const [card, start] = await Promise.all([aiHelpFlagOn("card", sessionUser), aiHelpFlagOn("start", sessionUser)]);
  // Both off: no account and no wallet read.
  if (!card && !start) return AI_HELP_OFF;
  const guard = await requireUser(req);
  if ("error" in guard) return AI_HELP_OFF;
  const db = getServiceClient();
  // The bar /api/mentor/usage shows and the chat admits by, so the door is there only when a message can start.
  const admitMinMicro = () => {
    const config = readMentorConfig();
    const services = resolveMentorServices(db, { v2: config.v2Enabled === true });
    return services && freshMessageAdmissionMicro({ brain: services.brain, config, clock: { now: () => new Date() } }, guard.userId);
  };
  return { card, start, way: await readAiHelpWay(db, guard, (key, id) => flag(key, id, { throwOnError: true }), admitMinMicro) };
}

/**
 * GET /api/ai-help/switches (assistant-1225, SPEC section 2): { card, start, way } for the signed-in
 * caller. Signed out: everything off (today's app). A failed read: everything off as 503, so the browser
 * asks again and keeps what it shows. Grants nothing.
 */
export async function GET(req: NextRequest) {
  let body: AiHelpSwitches = AI_HELP_OFF;
  let status = 200;
  try {
    body = await read(req);
  } catch {
    status = 503;
  }
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}
