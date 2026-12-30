import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "@/lib/security/timing-safe";
import { getServiceClient } from "@/lib/supabase";
import { sendZohoEmail, type SendZohoEmailArgs } from "@/lib/email/zoho";
import { checkSuppression, sendUnlessSuppressed } from "@/lib/mail-suppression";
import { afterResponse } from "@/lib/after-response";
import { captureServerError } from "@/lib/sentry-capture";

import { signReminderToken } from "./tokens";

export type ReminderDb = ReturnType<typeof getServiceClient>;
export const enabled = (name: string) => process.env[name] === "true";
export const noStore = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
export function cronAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && safeEqual(req.headers.get("authorization"), `Bearer ${secret}`);
}
export function cronError(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: noStore });
}
export function assertDb(error: { message: string } | null) {
  // Do not return database messages, email addresses or provider bodies.
  if (error) throw new Error("Reminder database operation failed");
}
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
// Use the canonical HTTPS origin, never a caller-supplied Host header.
export const SITE = "https://medpruf.com";
export const CONFIRMATION_COOLDOWN_MS = 60 * 60_000;
export function unsubscribeUrl(kind: "exam" | "study", token: string, lang?: "de" | "en"): string {
  // a30: links carry the language so the confirmation page answers in it (ONB-54).
  return `${SITE}/api/${kind === "exam" ? "reminders" : "nudge"}?unsub=${encodeURIComponent(signReminderToken(`${kind}-unsubscribe`, token))}${lang ? `&lang=${lang}` : ""}`;
}

export interface Delivery {
  keys: Record<string, string | number>;
  /** Logged with the reservation, not part of the idempotency key (a30: study_nudge_sends.kind). */
  extra?: Record<string, string>;
  isSubscribed: () => Promise<boolean>;
  /**
   * a-journey-engine: checked once before the reservation; false skips the
   * delivery (exam deadline mails stop at two per recipient and deadline even
   * when a corrected close moves the planned offsets).
   */
  withinCap?: () => Promise<boolean>;
  /** Email channel: the do-not-email list is checked and Zoho sends. */
  mail?: SendZohoEmailArgs;
  /** Any other channel (a30: the customer Telegram bot). Resolves true only on provider acceptance. */
  send?: () => Promise<boolean>;
  onSent?: () => Promise<void>;
}
// b39: the do-not-email list governs mail only; it has no Telegram identity.
async function suppressed(db: ReminderDb, delivery: Delivery): Promise<boolean> {
  return !!delivery.mail && await checkSuppression(db, delivery.mail.to, "marketing") !== "clear";
}
/** Does the list hold reminders to this address? For Settings, so no card says "on" while nothing arrives. Unreadable = not said. Ask only for an address the learner has proven: the answer is about its owner. */
export async function mailHeld(db: ReminderDb, address: string): Promise<boolean> {
  try { return await checkSuppression(db, address, "marketing") !== "clear"; } catch { return false; }
}
/**
 * a-rel-0102-fix: the confirmation link to an address nobody has proven. The
 * list is read and the mail sent after the response, so neither the words nor
 * the time of the answer tell whether the list stopped it. The caller answers
 * "sent" and keeps the cooldown whatever happens here; a mail the provider did
 * not take is reported without the address, and the learner can ask again after
 * the cooldown.
 */
export async function sendConfirmationUnseen(db: ReminderDb, kind: "exam" | "study", mail: SendZohoEmailArgs): Promise<void> {
  await afterResponse(`${kind}-reminder-confirmation`, async () => {
    const sent = await sendUnlessSuppressed(db, "transactional", mail);
    if (!sent.ok && sent.reason !== "suppressed" && sent.reason !== "invalid_address") {
      captureServerError(new Error(`reminder confirmation not sent: ${sent.reason}`), { route: "reminders", phase: `${kind}_confirmation` });
    }
  });
}
export async function deliverBatch(db: ReminderDb, table: string, deliveries: Delivery[], dryRun: boolean, now: Date) {
  const counts = { eligible: deliveries.length, pending: 0, sent: 0, failed: 0, skipped: 0 };
  for (const delivery of deliveries) {
    let query = db.from(table).select("id");
    for (const [key, value] of Object.entries(delivery.keys)) query = query.eq(key, value);
    const existing = await query.maybeSingle();
    assertDb(existing.error);
    if (existing.data) { counts.skipped++; continue; }
    if (delivery.withinCap && !await delivery.withinCap()) { counts.skipped++; continue; }
    // b39: the shared do-not-email list (opt-outs, bounces) wins over any
    // subscription row. An unreadable list throws, aborting the run like any
    // other database failure, so an outage is visible and nothing is sent.
    if (!await delivery.isSubscribed() || await suppressed(db, delivery)) { counts.skipped++; continue; }
    counts.pending++;
    if (dryRun) continue;

    // Atomic unique insertion before the provider call fences concurrent cron
    // invocations and crash retries. Claimed/failed rows are NEVER auto-retried:
    // an ambiguous provider response cannot establish non-delivery.
    const claim = await db.from(table).insert({ ...delivery.keys, ...delivery.extra, status: "claimed" }).select("id").single();
    if (claim.error?.code === "23505") { counts.skipped++; continue; }
    assertDb(claim.error);
    if (!claim.data) throw new Error("Reminder reservation missing");
    // Re-check opt-out after acquiring the reservation, right before sending.
    if (!await delivery.isSubscribed() || await suppressed(db, delivery)) {
      // Nothing reached the provider: drop the reservation so the ledger never
      // shows a held send that could not have gone out.
      assertDb((await db.from(table).delete().eq("id", claim.data.id)).error);
      counts.skipped++; continue;
    }
    let ok = false;
    try {
      if (delivery.mail) ok = (await sendZohoEmail(delivery.mail)).ok;
      else if (delivery.send) ok = await delivery.send();
    } catch { /* held for manual reconciliation */ }
    const stamp = await db.from(table).update({ status: ok ? "sent" : "failed", sent_at: ok ? now.toISOString() : null }).eq("id", claim.data.id);
    assertDb(stamp.error);
    if (ok) { counts.sent++; await delivery.onSent?.(); } else counts.failed++;
  }
  return counts;
}

export async function loadSubscriptions(db: ReminderDb, table: string, columns: string, filter: "exam" | "study", hour?: number) {
  const result: Record<string, unknown>[] = [];
  // Explicit pagination avoids PostgREST's default 1000-row truncation.
  for (let page = 0; page < 100; page++) {
    let query = db.from(table).select(columns).order("id").range(page * 100, page * 100 + 99);
    // a30: study prefs are read one chosen Vienna hour at a time, both channels.
    query = filter === "exam" ? query.eq("confirmed", true).is("unsubscribed_at", null) : query.eq("opt_in", true).eq("hour", hour ?? 9);
    const { data, error } = await query;
    assertDb(error);
    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    result.push(...rows);
    if (rows.length < 100) return result;
  }
  throw new Error("Reminder audience exceeds batch safety limit");
}
