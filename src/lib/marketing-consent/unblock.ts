/**
 * An explicit yes in the app lifts the block an Intercom unsubscribe left
 * (a-optin-live-0102; Reviewer P2-b of a-intercom-into-n2n3-1021).
 *
 * The unsubscribe webhook writes one do-not-email row per address: cause
 * opt_out, scope marketing, source "intercom:<topic>". Without this step a
 * learner who later says yes in Settings, on Home or at sign-up stays blocked.
 *
 * Lifted: exactly those rows, for the learner's current, proven address, and
 * only when they are older than the recorded yes. Never: a Stopp by mail, a
 * hand-set row (source track-a:never-marketing-*), a complaint, a bounce, a row
 * widened to every mail, or an unsubscribe made after the yes. An address
 * nobody confirmed lifts nothing (someone else may own it), also not when it
 * is confirmed later: the learner sees in Settings that it is blocked and can
 * say yes again. A no after such a yes puts the block back, whether it was given
 * in the app or pulled back from Intercom by the consent mirror, unless a person
 * has lifted a row of the address since.
 *
 * The row is never deleted: the audited lift RPC records who and why. Intercom
 * keeps its own unsubscribed flag; clearing it belongs to the consent mirror,
 * which is off. Any failure leaves the block and is reported without the
 * address.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { HANDLED_TOPICS, suppressionSourceFor } from "@/lib/intercom/webhook";
import { SUPPRESSION_TABLE, checkSuppression, liftSuppression, loadActiveSuppressions, recordSuppression, suppressionKey, type SuppressionHit } from "@/lib/mail-suppression";
import { captureServerError } from "@/lib/sentry-capture";
import { addressProven, marketingAllowed } from "./index";

export const LIFT_ACTOR = "learner:app";
export const LIFT_REASON = "yes in the app after an Intercom unsubscribe";
const INTERCOM_SOURCES: ReadonlySet<string> = new Set(HANDLED_TOPICS.map(suppressionSourceFor));

/** Pure: is this active row an Intercom unsubscribe older than the yes? */
export function liftableByYes(hit: SuppressionHit, yesAt: number): boolean {
  if (hit.cause !== "opt_out" || hit.scope !== "marketing" || !INTERCOM_SOURCES.has(hit.source)) return false;
  const written = Date.parse(hit.created_at);
  return Number.isFinite(written) && written < yesAt;
}

export type LiftOutcome = "lifted" | "none" | "not_allowed" | "failed";

/** Never throws. Reads the recorded yes itself; the caller passes no value. */
export async function liftIntercomUnsubscribe(sb: SupabaseClient, userId: string): Promise<LiftOutcome> {
  try {
    const { data, error } = await sb.from("users").select("email, email_verified_at, email_status, marketing_opt_in, marketing_consent_at").eq("id", userId).maybeSingle();
    if (error) throw new Error("consent read failed");
    const user = data as { email: string | null; marketing_opt_in: unknown; marketing_consent_at: string | null } | null;
    const yesAt = Date.parse(user?.marketing_consent_at ?? "");
    const key = suppressionKey(user?.email);
    if (!marketingAllowed(user) || !Number.isFinite(yesAt) || key === null) return "not_allowed";
    const rows = ((await loadActiveSuppressions(sb, [key])).get(key) ?? []).filter((hit) => liftableByYes(hit, yesAt));
    let lifted = false;
    for (const row of rows) lifted = (await liftSuppression(sb, row.id, LIFT_ACTOR, LIFT_REASON)) || lifted;
    return lifted ? "lifted" : "none";
  } catch (err) {
    captureServerError(err, { route: "marketing-consent", phase: "lift_intercom_unsubscribe", userId });
    return "failed";
  }
}

/**
 * A no after a yes that lifted an Intercom unsubscribe: the block returns with
 * its own source, so the learner is never less protected than before the yes,
 * and a later yes can lift it again. Only while that yes is the last lift of
 * this address: a row of any cause that a person lifted later was lifted on the
 * learner's word, often for the reminders the list also holds, and a no to news
 * does not undo it. Never throws.
 */
export async function restoreIntercomUnsubscribe(sb: SupabaseClient, userId: string): Promise<"restored" | "none" | "failed"> {
  try {
    const user = await sb.from("users").select("email").eq("id", userId).maybeSingle();
    if (user.error) throw new Error("address read failed");
    const email = user.data?.email as string | null | undefined;
    const key = suppressionKey(email);
    if (!email || key === null) return "none";
    const { data, error } = await sb.from(SUPPRESSION_TABLE).select("source, lifted_by, lifted_at").eq("email_key", key).not("lifted_at", "is", null).order("lifted_at", { ascending: false }).limit(1);
    if (error) throw new Error("lifted rows unreadable");
    const last = (data ?? [])[0] as { source: string; lifted_by: string | null } | undefined;
    if (last?.lifted_by !== LIFT_ACTOR || !INTERCOM_SOURCES.has(last.source)) return "none";
    const source = last.source;
    await recordSuppression(sb, { email, cause: "opt_out", scope: "marketing", source, actor: LIFT_ACTOR, userId, note: "a no after a lifted Intercom unsubscribe" }, { mirror: "skip" });
    return "restored";
  } catch (err) {
    captureServerError(err, { route: "marketing-consent", phase: "restore_intercom_unsubscribe", userId });
    return "failed";
  }
}

/**
 * Does the do-not-email list hold news to this learner's address although they
 * said yes? Null when that cannot be read. An address the learner has not proven
 * is never looked up: anyone can type someone else's, and the card then asks for
 * the confirmation anyway.
 */
export async function newsBlocked(sb: SupabaseClient, userId: string): Promise<boolean | null> {
  try {
    const { data, error } = await sb.from("users").select("email, email_verified_at, email_status").eq("id", userId).maybeSingle();
    if (error) return null;
    if (!data?.email || !addressProven(data)) return false;
    return (await checkSuppression(sb, data.email as string, "marketing")) === "suppressed";
  } catch {
    return null;
  }
}
