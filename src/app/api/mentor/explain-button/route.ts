import { NextResponse, type NextRequest } from "next/server";
import { resolveOptionalUser } from "@/lib/auth-guard";
import { explainButtonOn } from "@/lib/mentor/explain-button-flag";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * GET /api/mentor/explain-button (a-explain-button-1214, SPEC R2): { on } for the signed-in caller.
 * Identity from the signed session token only (no users read); signed out: { on: false }.
 * Any error answers { on: false } (fail closed = today's card). Only the boolean leaves the server.
 */
export async function GET(req: NextRequest) {
  let on = false;
  try {
    const userId = resolveOptionalUser(req);
    on = userId ? await explainButtonOn(userId) : false;
  } catch {
    on = false;
  }
  return NextResponse.json({ on }, { headers: { "cache-control": "no-store" } });
}
