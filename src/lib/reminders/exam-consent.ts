import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { resolveOptionalUser } from "@/lib/auth-guard";
import { sanitizeAttribution } from "@/lib/attribution";
import { EXAM_SOURCE_IDS } from "@/lib/topics";
import { sendUnlessSuppressed } from "@/lib/mail-suppression";
import { checkRateLimit, callerIdentity, rateKey } from "@/lib/rate-limit";
import { assertDb, CONFIRMATION_COOLDOWN_MS, enabled, noStore, sendConfirmationUnseen, SITE } from "./common";
import { renderReminderConfirmation } from "@/lib/email/reminder-confirm-template";
import { provenDestination } from "./study-consent";
import { confirmFormPage, linkLang, readConfirmForm, resultPage } from "./link-page";
import { normalizeEmail, signReminderToken, unsubscribeCredential, verifyReminderToken } from "./tokens";

const exams = new Set<string>([...EXAM_SOURCE_IDS, "all"]);
const response = (body: object, status = 200) => NextResponse.json(body, { status, headers: noStore });
export async function subscribeExamReminder(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = typeof body?.email === "string" ? normalizeEmail(body.email) : "";
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return response({ error: "Invalid email" }, 400);
    const exam = exams.has(String(body?.exam_type)) ? String(body.exam_type) : "all";
    const locale = ["de", "en", "ru", "uk", "tr", "ar"].includes(String(body?.locale)) ? String(body.locale) : "de";
    // Per-IP burst limit (per instance). The durable per-address cooldown below
    // is the real fence against confirmation-mail flooding.
    if (!checkRateLimit({ key: rateKey("exam-reminder-signup", callerIdentity(req)), limit: 10, windowMs: 10 * 60_000 }).allowed) return response({ error: "Too many requests; please retry later" }, 429);
    const db = getServiceClient();
    const userId = resolveOptionalUser(req);
    let linkedUserId: string | null = null;
    if (userId) {
      const user = await db.from("users").select("id,email,email_status,email_verified_at").eq("id", userId).maybeSingle();
      assertDb(user.error);
      // a-reminder-claim-fix-1206: a new row is owned by the session only for
      // its own, mailbox-proven address; any other address stays ownerless.
      if (user.data && provenDestination(user.data) === email) linkedUserId = userId;
    }
    const source = typeof body?.source === "string" ? body.source.trim().slice(0, 40) : "landing";
    // The open signup form keeps its b19 gate: no confirmation mail while the
    // dated sender is off. The signed-in in-app opt-in (a-d5b) has its own route.
    const result = await subscribeExamAddress(db, { email, exam, locale, source, attribution: body?.attribution, userId: linkedUserId }, enabled("EXAM_REMINDERS_ENABLED"));
    if (result.mail === "failed") return response({ error: "Could not send confirmation; please retry" }, 503);
    return response({ ok: true, confirmation_pending: result.confirmation_pending });
  } catch { return response({ error: "Could not save reminder; please retry" }, 503); }
}
type ExamConsentRow = { confirmed?: unknown; unsubscribed_at?: unknown; consent_version?: unknown; consent_email?: unknown };
/** The b19 rule for an active subscription: confirmed, not opted out, consent bound to this address. */
export function examConsentActive(row: ExamConsentRow | null | undefined, email: string): boolean {
  return row?.confirmed === true && !row.unsubscribed_at && (row.consent_version == null || row.consent_email === email);
}
export type ExamSubscribeInput = { email: string; exam: string; locale: string; source: string; attribution?: unknown; userId: string | null };
/** sent: a confirmation mail was accepted (`unseen`: asked for, whatever became of it); cooldown: one went out inside the last hour; withheld: the do-not-email list blocks it; skipped: not sent by design (already active or the gate is closed); failed: provider or list error, nothing accepted. */
export type ConfirmationMail = "sent" | "cooldown" | "withheld" | "skipped" | "failed";
/**
 * Creates or reuses the (address, exam) row and, when `sendConfirmation`,
 * mails the double opt-in link. Never confirms, never clears an opt-out:
 * only the emailed, purpose-bound credential grants consent. Throws on a
 * database failure. `unseen`: nobody has proven this address, so the answer is
 * "sent" before the do-not-email list is read (sendConfirmationUnseen).
 */
export async function subscribeExamAddress(db: ReturnType<typeof getServiceClient>, input: ExamSubscribeInput, sendConfirmation: boolean, unseen = false): Promise<{ confirmation_pending: boolean; mail: ConfirmationMail; rowId?: number }> {
  const { email, exam, locale } = input;
  const columns = "id,confirmation_token,confirmed,consent_email,consent_confirmed_at,consent_version,unsubscribed_at";
  const existing = await db.from("exam_reminders").select(columns).eq("email", email).eq("exam_type", exam).maybeSingle();
  assertDb(existing.error);
  let row = existing.data;
  if (!row) {
    const created = await db.from("exam_reminders").insert({ email, exam_type: exam, locale, source: input.source, utm: sanitizeAttribution(input.attribution) ?? null, user_id: input.userId, confirmed: false, confirmation_token: randomUUID() }).select(columns).single();
    if (created.error?.code === "23505") return { confirmation_pending: true, mail: "skipped" };
    assertDb(created.error);
    row = created.data;
  }
  if (!row) throw new Error("Missing subscription");
  // Anonymous repeats NEVER clear an unsubscribe or activate a historical row.
  // Only possession of the emailed, purpose-bound credential grants consent.
  if (examConsentActive(row, email)) return { confirmation_pending: false, mail: "skipped", rowId: row.id };
  if (!sendConfirmation) return { confirmation_pending: true, mail: "skipped", rowId: row.id };
  if (!await claimConfirmationSlot(db, row.id, email)) return { confirmation_pending: true, mail: "cooldown", rowId: row.id };
  const lang = locale === "de" ? "de" : "en";
  const url = `${SITE}/api/reminders?confirm=${encodeURIComponent(signReminderToken("exam-confirm", row.confirmation_token))}&lang=${lang}`;
  const mail = { to: email, ...renderReminderConfirmation("exam", lang, url) };
  if (unseen) { await sendConfirmationUnseen(db, "exam", mail); return { confirmation_pending: true, mail: "sent", rowId: row.id }; }
  // a46: the confirmation answers the visitor's own request (transactional),
  // but a bounced or complained address is still never mailed. A withheld
  // address answers like a sent one on the open form, so it never reveals the list.
  const sent = await sendUnlessSuppressed(db, "transactional", mail);
  if (sent.ok) return { confirmation_pending: true, mail: "sent", rowId: row.id };
  if (sent.reason === "suppressed" || sent.reason === "invalid_address") return { confirmation_pending: true, mail: "withheld", rowId: row.id };
  // Release the slot so a genuine retry is possible; no mail was accepted.
  assertDb((await db.from("exam_reminders").update({ confirmation_sent_at: null }).eq("id", row.id)).error);
  return { confirmation_pending: true, mail: "failed" };
}
// At most one confirmation mail per normalized address per cooldown, across
// every exam type row; the slot is claimed by a conditional UPDATE before the
// provider call so concurrent requests cannot both send.
async function claimConfirmationSlot(db: ReturnType<typeof getServiceClient>, id: number, email: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - CONFIRMATION_COOLDOWN_MS).toISOString();
  const recent = await db.from("exam_reminders").select("id").eq("email", email).gte("confirmation_sent_at", cutoff).limit(1);
  assertDb(recent.error);
  if (recent.data?.length) return false;
  const claim = await db.from("exam_reminders").update({ confirmation_sent_at: new Date().toISOString() }).eq("id", id).or(`confirmation_sent_at.is.null,confirmation_sent_at.lt."${cutoff}"`).select("id").maybeSingle();
  assertDb(claim.error);
  return !!claim.data;
}
export async function examReminderLink(req: NextRequest) {
  const confirmation = req.nextUrl.searchParams.get("confirm");
  const unsub = req.nextUrl.searchParams.get("unsub");
  const lang = linkLang(req.nextUrl.searchParams.get("lang"));
  if (confirmation === null && unsub === null) return response({ error: "Missing token" }, 400);
  if (confirmation !== null) {
    // a30 (b19 S4): a GET only shows the button; the POST below confirms.
    try {
      return verifyReminderToken(confirmation, "exam-confirm") ? confirmFormPage(lang, "exam", "/api/reminders", confirmation) : resultPage(lang, "exam", "invalid");
    } catch { return resultPage(lang, "exam", "retry"); }
  }
  try {
    const token = unsubscribeCredential(unsub!, "exam");
    if (!token) return resultPage(lang, "exam", "invalid");
    // The RPC revokes overlapping subscriptions for this normalized address.
    // No recipient address or row-existence signal is returned to this handler.
    const result = await getServiceClient().rpc("unsubscribe_exam_reminders", { p_token: token });
    assertDb(result.error);
    return resultPage(lang, "exam", "unsubscribed");
  } catch { return resultPage(lang, "exam", "retry"); }
}
/** Form POST from the confirmation page; null when the request is not that form. */
export async function confirmExamReminderForm(req: NextRequest) {
  const form = await readConfirmForm(req);
  if (!form) return null;
  try {
    const token = verifyReminderToken(form.token, "exam-confirm");
    if (!token) return resultPage(form.lang, "exam", "invalid");
    const result = await getServiceClient().rpc("confirm_exam_reminder", { p_token: token });
    assertDb(result.error);
    return resultPage(form.lang, "exam", result.data ? "confirmed" : "invalid");
  } catch { return resultPage(form.lang, "exam", "retry"); }
}
