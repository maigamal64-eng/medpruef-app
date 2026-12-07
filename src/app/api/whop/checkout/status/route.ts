import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth-guard';
import { getServiceClient } from '@/lib/supabase';
import { declinedTrialAfterRedirect, pendingCheckout, type PaymentSignalRow } from '@/lib/checkout-pending';
import { unpaidCheckoutReleasedFor } from '@/lib/checkout-lock-server';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;
/** A signed, bounded ledger read. Redirects are pending, never paid receipts. */
export async function GET(req: NextRequest) {
  const guard = await requireUser(req);
  if ('error' in guard) return guard.error;
  try {
    const { data, error } = await getServiceClient().from('payment_events')
      .select('event,created_at,tier,checkout_session_id,reason,metadata').eq('user_id', guard.userId)
      .gte('created_at', new Date(Date.now() - 48 * 60 * 60_000).toISOString())
      .in('event', ['checkout_redirected', 'grant_succeeded', 'grant_failed', 'webhook_received', 'checkout_failed']).order('created_at', { ascending: false }).limit(100);
    if (error) return NextResponse.json({ error: 'Status unavailable' }, { status: 503 });
    let pending = pendingCheckout(data ?? [], Date.now(), 48 * 60 * 60_000);
    // a-lock-dedupe-1119, a-lock-rebase-1208: an unpaid redirect (settle window over, no payment captured
    // or pending for the user or the checkout, back on medpruf.com or not) frees itself on read. Any
    // unreadable part keeps the lock.
    // a-lock-rebase-1208 (review M2): a released redirect younger than 24 h is still reported as `released`,
    // so the strip keeps a quiet "Zahlung prüfen" for a learner who paid while no webhook has reached us.
    // It never greys the pay buttons.
    let released: typeof pending = null;
    if (pending && await unpaidCheckoutReleasedFor(getServiceClient(), (data ?? []) as PaymentSignalRow[], pending)) {
      if (Date.now() - Date.parse(pending.created_at) < 24 * 60 * 60_000) released = pending;
      pending = null;
    }
    const view = (row: NonNullable<typeof pending>) => {
      const meta = (row as { metadata?: { extends_from?: unknown } }).metadata;
      const extendsFrom = typeof meta?.extends_from === 'string' ? meta.extends_from : null;
      return { tier: row.tier, created_at: row.created_at, reference: row.checkout_session_id ?? null, extends_from: extendsFrom, expired: Date.now() - Date.parse(row.created_at) >= 24 * 60 * 60_000 };
    };
    const declined = pending ? null : declinedTrialAfterRedirect(data ?? []);
    return NextResponse.json({ declined, pending: pending ? view(pending) : null, released: released ? view(released) : null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch { return NextResponse.json({ error: 'Status unavailable' }, { status: 503 }); }
}
