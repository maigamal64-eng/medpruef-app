import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth-guard';
import { getServiceClient } from '@/lib/supabase';
import { declinedTrialAfterRedirect, pendingCheckout, type PaymentSignalRow } from '@/lib/checkout-pending';
import { abandonedReturnReleasedFor } from '@/lib/checkout-lock-server';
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
    // a-lock-dedupe-1119: an abandoned return (back from Whop, settle window over, no payment captured
    // or pending for the user or the checkout) frees itself on read. Any unreadable part keeps the lock.
    if (pending && await abandonedReturnReleasedFor(getServiceClient(), guard.userId, (data ?? []) as PaymentSignalRow[], pending, '/api/whop/checkout/status')) pending = null;
    const meta = (pending as { metadata?: { extends_from?: unknown } } | null)?.metadata;
    const extendsFrom = typeof meta?.extends_from === 'string' ? meta.extends_from : null;
    const declined = pending ? null : declinedTrialAfterRedirect(data ?? []);
    return NextResponse.json({ declined, pending: pending ? { tier: pending.tier, created_at: pending.created_at, reference: pending.checkout_session_id ?? null, extends_from: extendsFrom, expired: Date.now() - Date.parse(pending.created_at) >= 24 * 60 * 60_000 } : null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch { return NextResponse.json({ error: 'Status unavailable' }, { status: 503 }); }
}
