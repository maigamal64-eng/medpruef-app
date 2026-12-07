export type CheckoutEvent = { event: string; created_at: string; tier?: string | null; checkout_session_id?: string | null; reason?: string | null };

/**
 * A Whop charge can still be settling right after the buyer returns, so a
 * "no payment found" check only counts as verified once this long has passed
 * since the redirect. Earlier checks never release the second-checkout guard.
 */
export const CHECKOUT_SETTLE_MS = 10 * 60_000;

/**
 * a-trial-checkout-1104: a declined card-trial start (payment.failed, no
 * recovery link) is a final answer at once, not a settling charge: the webhook
 * writes this reason on checkout_failed and the pending state releases.
 */
export const CARD_DECLINED_REASON = 'card_declined';

function declinedAfter(row: CheckoutEvent, redirect: CheckoutEvent): boolean {
  return row.event === 'checkout_failed' && row.reason === CARD_DECLINED_REASON && row.tier === redirect.tier
    && Date.parse(row.created_at) >= Date.parse(redirect.created_at);
}

function verifiedAbsentAfter(row: CheckoutEvent, redirect: CheckoutEvent): boolean {
  if (declinedAfter(row, redirect)) return true;
  return row.event === 'checkout_failed' && row.reason === 'verified_payment_not_found' && row.tier === redirect.tier
    && Date.parse(row.created_at) >= Date.parse(redirect.created_at) + CHECKOUT_SETTLE_MS;
}

/**
 * The card tier whose latest redirect ended in a decline (no grant since), or
 * null. The strip then offers "another card" and "the monthly plan".
 */
export function declinedTrialAfterRedirect(events: readonly CheckoutEvent[], now = Date.now()): string | null {
  const latest = [...events].sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const redirect = latest.find(row => row.event === 'checkout_redirected');
  if (!redirect || !redirect.tier || now - Date.parse(redirect.created_at) >= 24 * 60 * 60_000) return null;
  if (latest.some(row => row.event === 'grant_succeeded' && Date.parse(row.created_at) >= Date.parse(redirect.created_at))) return null;
  return latest.some(row => declinedAfter(row, redirect)) ? redirect.tier : null;
}

/** A ledger row as the lock rules read it; webhook_received rows carry the Whop event name in metadata. */
export type PaymentSignalRow = CheckoutEvent & { metadata?: { whop_event?: unknown } | null };

const DECLINE_WHOP_EVENTS = new Set(['payment.failed', 'payment_failed']);

/**
 * a-lock-dedupe-1119: is a payment for this checkout captured or pending
 * capture since the redirect? A grant (or a held grant: money arrived) or any
 * Whop webhook other than the decline itself counts, an unnamed webhook too.
 * A captured payment always wins over a release.
 */
export function paymentSignalAfter(events: readonly PaymentSignalRow[], sinceIso: string): boolean {
  const since = Date.parse(sinceIso);
  return events.some(row => {
    if (Date.parse(row.created_at) < since) return false;
    if (row.event === 'grant_succeeded' || row.event === 'grant_failed') return true;
    if (row.event !== 'webhook_received') return false;
    const name = row.metadata?.whop_event;
    return !(typeof name === 'string' && DECLINE_WHOP_EVENTS.has(name));
  });
}

/**
 * a-lock-dedupe-1119 rule 1: should the webhook write the release row for a
 * declined first purchase of this tier? Only for a redirect of that tier, with
 * no payment signal since and no release row since (three declines of one
 * checkout write one row).
 */
export function latestRedirectOfTier(events: readonly PaymentSignalRow[], tier: string): PaymentSignalRow | null {
  const latest = [...events].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return latest.find(row => row.event === 'checkout_redirected' && row.tier === tier) ?? null;
}

/**
 * `payment` names the failed payment's own checkout (the ch_ id Whop sends) and creation time. A decline
 * that belongs to another checkout, or (without a ch_ id) was created before the redirect, never releases
 * the newer lock: 'other_checkout'.
 */
export function firstPurchaseReleaseDecision(
  events: readonly PaymentSignalRow[], tier: string, payment?: { checkoutConfigId: string | null; createdAtMs: number | null },
): 'write' | 'no_redirect' | 'payment_signal' | 'already_released' | 'other_checkout' {
  const latest = [...events].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const redirect = latestRedirectOfTier(latest, tier);
  if (!redirect) return 'no_redirect';
  if (payment) {
    if (payment.checkoutConfigId && redirect.checkout_session_id) {
      if (payment.checkoutConfigId !== redirect.checkout_session_id) return 'other_checkout';
    } else if (payment.createdAtMs !== null && payment.createdAtMs < Date.parse(redirect.created_at)) return 'other_checkout';
  }
  if (paymentSignalAfter(latest, redirect.created_at)) return 'payment_signal';
  if (latest.some(row => verifiedAbsentAfter(row, redirect))) return 'already_released';
  return 'write';
}

/**
 * a-lock-dedupe-1119 rule 2, widened by a-lock-rebase-1208: an unpaid redirect
 * releases itself on read once the settle window since the latest redirect has
 * run and no payment is captured or pending for it. A return to medpruf.com is
 * no longer needed: a learner who closed the Whop tab writes no checkout_return
 * and was locked to the 24 h ceiling.
 */
export function unpaidRedirectReleased(events: readonly PaymentSignalRow[], now = Date.now()): boolean {
  const latest = [...events].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const redirect = latest.find(row => row.event === 'checkout_redirected');
  if (!redirect || now - Date.parse(redirect.created_at) < CHECKOUT_SETTLE_MS) return false;
  return !paymentSignalAfter(latest, redirect.created_at);
}

/** A redirect is a hand-off, never proof of payment. Avoid a second checkout while it resolves. */
export function pendingCheckout(events: readonly CheckoutEvent[], now = Date.now(), windowMs = 30 * 60_000): CheckoutEvent | null {
  const latest = [...events].sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const redirect = latest.find(row => row.event === 'checkout_redirected' && now >= Date.parse(row.created_at) && now - Date.parse(row.created_at) < windowMs);
  if (!redirect) return null;
  return latest.some(row => ((row.event === 'grant_succeeded' && Date.parse(row.created_at) >= Date.parse(redirect.created_at)) || verifiedAbsentAfter(row, redirect))) ? null : redirect;
}

/**
 * The verify route records a verified no-payment result at most once per
 * redirect, and only after the settle window, so polling never floods
 * payment_events or releases the guard while a charge is in flight.
 */
export function shouldRecordVerifiedAbsent(events: readonly CheckoutEvent[], tier: string, now = Date.now()): boolean {
  const latest = [...events].sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const redirect = latest.find(row => row.event === 'checkout_redirected' && row.tier === tier && now >= Date.parse(row.created_at));
  if (!redirect || now - Date.parse(redirect.created_at) < CHECKOUT_SETTLE_MS) return false;
  return !latest.some(row => verifiedAbsentAfter(row, redirect));
}

/**
 * Issue 7 (user activity 2026-10-12): may the success page say "no payment
 * arrived" as a result rather than "still checking"? Only when the verified
 * no-payment row that releases the /pricing second-checkout guard is
 * present for the tier's latest redirect, so the page and pendingCheckout
 * agree. null when there is no redirect row for the tier (a best-effort
 * write may be missing): the page then waits its own settle window.
 */
export function noPaymentSettled(events: readonly CheckoutEvent[], tier: string): boolean | null {
  const latest = [...events].sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const redirect = latest.find(row => row.event === 'checkout_redirected' && row.tier === tier);
  if (!redirect) return null;
  return latest.some(row => verifiedAbsentAfter(row, redirect));
}

/** Billing help mails use an ASCII-only subject: some mobile clients (Yahoo) mangle percent-encoded umlauts. */
export const BILLING_MAIL_SUBJECT = 'MedPruef payment and access';

/**
 * What the pending strip shows. 'absent' only on a final verify answer
 * (verifyAbsentFinal); elapsed time alone never claims that no payment
 * arrived (an unmapped payment logs grant_failed, which status ignores).
 */
export function pendingStripView(pending: { expired?: boolean } | null, absent: boolean): 'none' | 'pending' | 'ceiling' | 'absent' {
  if (absent) return 'absent';
  if (!pending) return 'none';
  return pending.expired ? 'ceiling' : 'pending';
}

/**
 * Is a verify no-payment answer final for the strip? Same rule as the success
 * page: the server's settled flag wins; without one (trial verify) wait the
 * guard window from the first answer. Never before the redirect is old enough
 * (settle window for a purchase, the 30 minute guard window for a trial).
 */
export function verifyAbsentFinal(o: { tier: string; createdAt: string; settled: boolean | null | undefined; firstNoPaymentAt: number | null; now: number; trial: boolean }): boolean {
  const age = o.now - Date.parse(o.createdAt);
  if (age < (o.trial ? 30 * 60_000 : CHECKOUT_SETTLE_MS)) return false;
  if (o.settled === true) return true;
  if (o.settled === false) return false;
  // Trial verify records no release row: the redirect age (30 min guard window) is the anchor.
  if (o.trial) return true;
  return o.firstNoPaymentAt !== null && o.now - o.firstNoPaymentAt >= CHECKOUT_SETTLE_MS;
}
