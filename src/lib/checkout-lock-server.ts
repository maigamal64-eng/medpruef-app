import type { SupabaseClient } from "@supabase/supabase-js";
import { abandonedReturnReleased, CHECKOUT_SETTLE_MS, paymentSignalAfter, type PaymentSignalRow } from "@/lib/checkout-pending";
import { hasEventSince } from "@/lib/checkout-return-server";

/**
 * a-lock-dedupe-1119: payment signals tied to ONE checkout (its ch_ id), whoever the webhook mapped them
 * to. The generic webhook_received mirror row is written before the buyer is resolved (user_id null), and
 * several held or failed grants carry no user either, so a user-scoped read cannot see a payment that is
 * captured or pending for this checkout. null = unreadable (callers fail closed: nothing is released).
 */
export async function checkoutScopedSignals(sb: SupabaseClient, ch: string | null | undefined, sinceIso: string): Promise<PaymentSignalRow[] | null> {
  if (!ch) return [];
  const cols = "event,created_at,tier,reason,metadata";
  const events = ["webhook_received", "grant_failed", "grant_succeeded"];
  const [byMeta, byColumn] = await Promise.all([
    sb.from("payment_events").select(cols).eq("metadata->>checkout_config_id", ch).gte("created_at", sinceIso).in("event", events).order("created_at", { ascending: false }).limit(200),
    sb.from("payment_events").select(cols).eq("checkout_session_id", ch).gte("created_at", sinceIso).in("event", events).order("created_at", { ascending: false }).limit(200),
  ]);
  if (byMeta.error || byColumn.error) return null;
  return [...((byMeta.data ?? []) as PaymentSignalRow[]), ...((byColumn.data ?? []) as PaymentSignalRow[])];
}

/**
 * The abandoned-return rule for a server route (status read and the checkout POST guard use the same one):
 * the user-scoped rule, then no checkout-scoped payment signal either. Any unreadable part keeps the lock.
 */
export async function abandonedReturnReleasedFor(
  sb: SupabaseClient, userId: string, events: readonly PaymentSignalRow[],
  pending: { created_at: string; checkout_session_id?: string | null }, route: string, now = Date.now(),
): Promise<boolean> {
  if (now - Date.parse(pending.created_at) < CHECKOUT_SETTLE_MS) return false;
  const returned = await hasEventSince(sb, userId, "checkout_return", pending.created_at, route);
  if (!abandonedReturnReleased(events, returned, now)) return false;
  const scoped = await checkoutScopedSignals(sb, pending.checkout_session_id, pending.created_at);
  return scoped !== null && !paymentSignalAfter(scoped, pending.created_at);
}
