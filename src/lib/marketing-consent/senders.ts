/**
 * The opt-in, read by every sender of promotion (a-optin-live-0102; ruling
 * marketing-senders-split-1106 of 6 Nov). One query of its own, so a sender's
 * own columns never fail before migration 20270114090000: while the consent
 * column is missing nobody has agreed, and nobody is written to.
 *
 * Not here: service mail (the access-ending reminder, billing, account,
 * replies) and the exam and study reminders, which have their own confirmed
 * consent.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingConsentColumn } from "@/lib/intercom/contact-payload";
import { marketingAllowed, marketingConsentEnabled } from "./index";

const CHUNK = 100;

/**
 * The ids among `ids` a marketing sender may reach now (marketingAllowed).
 * Throws when the consent cannot be read for any other reason: the caller
 * sends nothing and writes no claim, so the next run retries.
 */
export async function loadMarketingAllowed(sb: SupabaseClient, ids: readonly string[]): Promise<Set<string>> {
  const allowed = new Set<string>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await sb.from("users").select("id, marketing_opt_in, email_verified_at, email_status").in("id", ids.slice(i, i + CHUNK));
    if (isMissingConsentColumn(error)) return new Set();
    if (error) throw new Error("marketing consent unreadable");
    for (const row of (data ?? []) as Array<{ id: string; marketing_opt_in: unknown }>) if (marketingAllowed(row)) allowed.add(row.id);
  }
  return allowed;
}

/** The same rule for one learner right before the claim and the send: a withdrawal during the run counts. Null = unreadable, never a yes. */
export async function marketingAllowedNow(sb: SupabaseClient, id: string): Promise<boolean | null> {
  try { return (await loadMarketingAllowed(sb, [id])).has(id); } catch { return null; }
}

/**
 * May a service mail to this learner also name plans and prices? The mail goes
 * out either way (without them it gets one neutral link, EXTEND_LINE). While the switch is on (the learner reads that offers come
 * only with consent): only with the opt-in. Before that: as today, except to a
 * learner with a stored no. An unreadable answer drops the offer.
 */
export async function offersInServiceMail(sb: SupabaseClient, id: string): Promise<boolean> {
  if (marketingConsentEnabled()) return (await marketingAllowedNow(sb, id)) === true;
  const { data, error } = await sb.from("users").select("marketing_opt_in, marketing_consent_at").eq("id", id).maybeSingle();
  if (error) return isMissingConsentColumn(error);
  return !(data?.marketing_opt_in === false && data.marketing_consent_at);
}
