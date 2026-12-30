/**
 * contact.unsubscribed and granular.unsubscribe on the one Intercom receiver
 * (a-intercom-suppression-sync, moved here by a-intercom-into-n2n3-1021 so the
 * route serves the Telegram bridge topic too).
 *
 * Intercom's unsubscribes feed our one do-not-email list (mail_suppression),
 * so a learner who says stop in Intercom gets no Zoho marketing mail either.
 * Behind MEDPRUF_INTERCOM_WEBHOOK_ENABLED (default off). Every write here
 * happens BEFORE the route answers: a write after a 200 that fails is lost
 * (Intercom does not resend after a 200).
 *
 * Idempotent on the notification id: a processed_webhook_events claim
 * (provider "intercom") before the write; a replay answers 200 duplicate.
 * The claim payload never carries an address. Intercom resends anything not
 * answered 200 within 5 s: the work gets 900 ms; when it is late the request
 * answers 503 and the work finishes in the background (it marks the claim, or
 * releases it on failure so the resend starts over). A failed write releases
 * the claim and answers 503. The Intercom write-back runs after the response.
 */
import * as Sentry from "@sentry/nextjs";

import { afterResponse } from "@/lib/after-response";
import {
  INTERCOM_FETCH_TIMEOUT_MS,
  intercomAccessToken,
  intercomHeaders,
  intercomRestBase,
} from "@/lib/intercom/api";
import {
  INTERCOM_CLAIM_PROVIDER,
  STALE_CLAIM_MS,
  WORK_BUDGET_MS,
  extractContact,
  isHandledTopic,
  parseNotification,
  suppressionSourceFor,
  type HandledTopic,
  type IntercomNotification,
  type NotifiedContact,
} from "@/lib/intercom/webhook";
import { normalizeMailAddress, recordSuppression } from "@/lib/mail-suppression";
import { setMarketingConsent } from "@/lib/marketing-consent";
import { scheduleIntercomContactSync } from "@/lib/intercom/sync";
import { getServiceClient } from "@/lib/supabase";

/** Budget for the contact read when the payload has neither address nor user id. */
const CONTACT_READ_TIMEOUT_MS = 600;

type Db = ReturnType<typeof getServiceClient>;
type Outcome = "suppressed" | "no_address" | "foreign_app" | "older_than_opt_in";

/** What the route answers: status plus a JSON body. */
export interface WebhookAnswer {
  status: number;
  body: Record<string, unknown>;
}

const answer = (body: Record<string, unknown>, status = 200): WebhookAnswer => ({ status, body });

function claimPayload(n: IntercomNotification, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { topic: n.topic, created_at: n.createdAt, delivery_attempts: n.deliveryAttempts, ...extra };
}

type ClaimResult = "claimed" | "duplicate" | "in_progress" | "error";

async function claim(db: Db, n: IntercomNotification): Promise<ClaimResult> {
  const insert = () =>
    db.from("processed_webhook_events").insert({ provider: INTERCOM_CLAIM_PROVIDER, event_id: n.id, payload: claimPayload(n, { phase: "claimed" }) });
  const { error } = await insert();
  if (!error) return "claimed";
  if (error.code !== "23505") return "error";
  const { data, error: readErr } = await db
    .from("processed_webhook_events")
    .select("processed_at, payload")
    .eq("provider", INTERCOM_CLAIM_PROVIDER)
    .eq("event_id", n.id)
    .maybeSingle();
  if (readErr) return "error";
  if (!data) return "in_progress"; // released between insert and read: the resend retries
  const payload = (data.payload ?? {}) as { outcome?: unknown };
  if (typeof payload.outcome === "string") return "duplicate";
  const at = Date.parse(String(data.processed_at ?? ""));
  if (!Number.isFinite(at) || Date.now() - at < STALE_CLAIM_MS) return "in_progress";
  // A crashed run left the claim without an outcome: take it over once
  // (compare-and-set on processed_at), then claim again.
  const { data: removed, error: delErr } = await db
    .from("processed_webhook_events")
    .delete()
    .eq("provider", INTERCOM_CLAIM_PROVIDER)
    .eq("event_id", n.id)
    .eq("processed_at", data.processed_at)
    .select("event_id");
  if (delErr || !Array.isArray(removed) || removed.length === 0) return "in_progress";
  const again = await insert();
  if (!again.error) return "claimed";
  return again.error.code === "23505" ? "in_progress" : "error";
}

async function markOutcome(db: Db, n: IntercomNotification, outcome: Outcome, extra: Record<string, unknown> = {}): Promise<void> {
  const { error } = await db
    .from("processed_webhook_events")
    .update({ payload: claimPayload(n, { phase: "done", outcome, ...extra }) })
    .eq("provider", INTERCOM_CLAIM_PROVIDER)
    .eq("event_id", n.id);
  if (error) Sentry.captureMessage(`Intercom webhook claim ${n.id} could not record outcome ${outcome}`, "warning");
}

async function releaseClaim(db: Db, n: IntercomNotification): Promise<void> {
  const { error } = await db.from("processed_webhook_events").delete().eq("provider", INTERCOM_CLAIM_PROVIDER).eq("event_id", n.id);
  if (error) Sentry.captureMessage(`Intercom webhook claim ${n.id} could not be released; the resend is deduped`, "error");
}

type ContactRead = { kind: "email"; email: string } | { kind: "absent" } | { kind: "unavailable" };

/**
 * Address of an Intercom contact by id (short budget). "absent" only when
 * Intercom answered that the contact has no address or does not exist;
 * anything else (no token, timeout, 429, 5xx) is "unavailable" and the
 * notification is retried, never acked without a row.
 */
async function readContactEmail(contactId: string): Promise<ContactRead> {
  const token = intercomAccessToken();
  const base = intercomRestBase();
  if (!token || !base) return { kind: "unavailable" };
  try {
    const res = await fetch(`${base}/contacts/${encodeURIComponent(contactId)}`, {
      headers: intercomHeaders(token),
      signal: AbortSignal.timeout(Math.min(CONTACT_READ_TIMEOUT_MS, INTERCOM_FETCH_TIMEOUT_MS)),
      redirect: "error",
      cache: "no-store",
    });
    if (res.status === 404) return { kind: "absent" };
    if (!res.ok) return { kind: "unavailable" };
    const body = (await res.json().catch(() => null)) as { email?: unknown } | null;
    if (!body) return { kind: "unavailable" };
    return typeof body.email === "string" && body.email.length > 0 ? { kind: "email", email: body.email } : { kind: "absent" };
  } catch {
    return { kind: "unavailable" };
  }
}

class WorkError extends Error {}

/**
 * How the learner's recorded yes relates to the notification.
 *   "newer"  the yes came after the unsubscribe (a resend that arrived late):
 *            it is the learner's latest word, so nothing is blocked.
 *   "older"  the unsubscribe came after the yes (or one of the two carries no
 *            time, or both fall in the same second): the opt-in is withdrawn.
 *   "none"   no yes on record, or the row cannot be read (before migration
 *            20270114090000 too): the suppression row alone counts.
 * notifiedAt has whole seconds, so only a yes at least one full second later is newer.
 */
async function recordedYes(db: Db, userId: string, notifiedAt: number | null): Promise<"newer" | "older" | "none"> {
  try {
    const { data, error } = await db.from("users").select("marketing_opt_in, marketing_consent_at").eq("id", userId).maybeSingle();
    if (error || !data || data.marketing_opt_in !== true) return "none";
    const decided = Date.parse(String(data.marketing_consent_at ?? ""));
    return notifiedAt !== null && Number.isFinite(decided) && decided >= (notifiedAt + 1) * 1000 ? "newer" : "older";
  } catch {
    return "none";
  }
}

async function suppressFor(db: Db, topic: HandledTopic, contact: NotifiedContact, notifiedAt: number | null = null): Promise<{ rows: number; matchedUser: boolean; superseded: boolean }> {
  const addresses = new Map<string, string>();
  const add = (email: string | null | undefined) => {
    const norm = normalizeMailAddress(email);
    if (norm && !addresses.has(norm)) addresses.set(norm, email as string);
  };
  const contactEmail = normalizeMailAddress(contact.email);
  let userId: string | null = null;
  if (contact.externalUserId) {
    const { data, error } = await db.from("users").select("id, email").eq("id", contact.externalUserId).maybeSingle();
    if (error) throw new WorkError("user read failed");
    const accountEmail = normalizeMailAddress(data?.email as string | null | undefined);
    // external_id is only as trustworthy as the Messenger identity: the account
    // address is used only when the contact has none of its own, and the row is
    // linked to the account only when the two addresses agree.
    if (data && (contactEmail === null || accountEmail === contactEmail)) {
      userId = data.id as string;
      if (contactEmail === null) add(data.email as string | null);
    }
  }
  add(contact.email);
  if (addresses.size === 0 && contact.contactId) {
    const read = await readContactEmail(contact.contactId);
    if (read.kind === "unavailable") throw new WorkError("contact read unavailable");
    if (read.kind === "email") add(read.email);
  }
  // a-optin-live-0102 (P2-b): the learner said yes in the app after this
  // unsubscribe, so a late resend must not block them again. Only for their
  // own account address: userId is set only when the addresses agree.
  const yes = userId ? await recordedYes(db, userId, notifiedAt) : "none";
  if (yes === "newer") return { rows: 0, matchedUser: true, superseded: true };
  let rows = 0;
  for (const email of addresses.values()) {
    const fromContact = normalizeMailAddress(contact.email) === normalizeMailAddress(email);
    try {
      await recordSuppression(
        db,
        {
          email,
          cause: "opt_out",
          scope: "marketing",
          source: suppressionSourceFor(topic),
          actor: "webhook:intercom",
          userId,
          note: `Intercom ${topic}`,
        },
        {
          mirror: "after",
          intercomContactId: fromContact ? contact.contactId : null,
          intercomAlreadyUnsubscribed: fromContact && contact.unsubscribedFromEmails,
        },
      );
    } catch {
      throw new WorkError("suppression write failed");
    }
    rows++;
  }
  // a-intercom-into-n2n3-1021: an unsubscribe at Intercom also withdraws the
  // learner's recorded marketing opt-in (compare-and-set, only a true flips),
  // so our own senders and the consent mirror agree with Intercom. Best
  // effort: the suppression row above is the binding record; before migration
  // 20270114090000 the column is missing and this is a no-op.
  // Reviewer P2-a: a late resend never undoes a newer in-app opt-in (it left
  // above); the withdrawal applies only to a yes older than the notification.
  if (userId && rows > 0 && yes === "older") {
    const withdrawn = await setMarketingConsent(db, userId, false, "intercom").catch(() => null);
    if (!withdrawn?.ok) {
      console.warn("[intercom-webhook] consent withdrawal not recorded", userId.replace(/-/g, "").slice(0, 8));
    } else if (withdrawn.changed) {
      // mp_marketing_opt_in on the contact follows (a no-op while the sync is off).
      scheduleIntercomContactSync(userId, "consent_change");
    }
  }
  return { rows, matchedUser: userId !== null, superseded: false };
}

async function work(db: Db, n: IntercomNotification, topic: HandledTopic): Promise<Outcome> {
  try {
    const contact = extractContact(n.item);
    const { rows, matchedUser, superseded } = await suppressFor(db, topic, contact, n.createdAt);
    if (superseded) {
      await markOutcome(db, n, "older_than_opt_in", { matched_user: true });
      return "older_than_opt_in";
    }
    if (rows === 0) {
      Sentry.captureMessage(`Intercom ${topic} ${n.id} carried no usable address; nothing suppressed`, "warning");
      await markOutcome(db, n, "no_address", { matched_user: matchedUser });
      return "no_address";
    }
    await markOutcome(db, n, "suppressed", { rows, matched_user: matchedUser });
    return "suppressed";
  } catch (err) {
    await releaseClaim(db, n);
    throw err;
  }
}

/**
 * The durable unsubscribe path for one signed, parsed body. Runs before the
 * response; returns the answer the route sends.
 */
export async function handleUnsubscribeNotification(body: unknown): Promise<WebhookAnswer> {
  const n = parseNotification(body);
  if (!n) return answer({ ok: true, ignored: "not_a_notification" });
  if (!isHandledTopic(n.topic)) return answer({ ok: true, ignored: "topic" });
  const topic = n.topic;
  const db = getServiceClient();
  let claimed: ClaimResult;
  try {
    claimed = await claim(db, n);
  } catch {
    claimed = "error";
  }
  if (claimed === "duplicate") return answer({ ok: true, duplicate: true });
  if (claimed === "in_progress") return answer({ error: "In progress; retry" }, 503);
  if (claimed === "error") return answer({ error: "Claim failed; retry" }, 503);

  const running = work(db, n, topic);
  type Raced = { kind: "done"; outcome: Outcome } | { kind: "failed" } | { kind: "late" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const raced: Raced = await Promise.race([
    running.then((outcome): Raced => ({ kind: "done", outcome }), (): Raced => ({ kind: "failed" })),
    new Promise<Raced>((resolve) => {
      timer = setTimeout(() => resolve({ kind: "late" }), WORK_BUDGET_MS);
    }),
  ]);
  if (timer) clearTimeout(timer);
  if (raced.kind === "done") return answer({ ok: true, outcome: raced.outcome });
  if (raced.kind === "failed") {
    Sentry.captureMessage(`Intercom webhook ${n.id} not processed; claim released, 503 for Intercom's resend`, "warning");
    return answer({ error: "Suppression pending; retry" }, 503);
  }
  // Late: finish in the background; the claim records the outcome or is released.
  await afterResponse("intercom-webhook-late", async () => {
    await running.catch(() => {
      Sentry.captureMessage(`Intercom webhook ${n.id} failed in the background; claim released, waiting for Intercom's resend`, "warning");
    });
  });
  return answer({ error: "Processing; retry" }, 503);
}
