import { repairWhopUserAccess } from "@/lib/whop-entitlement";
import { WHOP_STALE_CLAIM_MS } from "@/lib/whop-stranded-claim";
import { whopExtensionsEnabled } from "@/lib/whop-extension";
import { isPaidTier } from "@/lib/free-tier";
import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { requireUser } from "@/lib/auth-guard";
import { getServiceClient } from "@/lib/supabase";
import { tierToWhopPlan, TIERS, displayChargedCents, paginateWhopLedger, whopPlanQuery, dedupeById, extractWhopPayment, looksRefunded } from "@/lib/whop";
import { GRANTABLE_TIERS } from "@/lib/pricing-v2/offer";
import { accessIsReverseTrialOnly } from "@/lib/pricing-v2/reverse-trial-server";
import { extendOrInsertWhopSubscription, MEMBERSHIP_REQUIRED, reconcileUserTierPro, releaseWhopClaim } from "@/lib/whop-grant";
import { LEDGER_MISMATCH_EVENT, ledgerMatchMode, verifyLedgerProof } from "@/lib/whop-ledger-match";
import { pendingRevokeGuard } from "@/lib/whop-pending-revoke";
import { checkWhopPaymentForGrant } from "@/lib/whop-payment-read";
import { logPaymentEvent, hashEmail } from "@/lib/paymentEvents";
import { noPaymentSettled, shouldRecordVerifiedAbsent, type CheckoutEvent } from "@/lib/checkout-pending";
import { checkRateLimit, rateKey, rateLimitHeaders } from "@/lib/rate-limit";
import { qualifyReferralOnActivity } from "@/lib/referral-exam-reward";
import { rewardReferrerOnFirstCharge } from "@/lib/referral-mentor-credits";
import { mentorOpenForAccount } from "@/lib/mentor/access-account";
import { afterResponse } from "@/lib/after-response";
import { paidAmountCents } from "@/lib/mentor/credits/grant-payment";
import { alertAmountMismatch, chargedAmountCents, capturedChargeCents, decideAmountGuard, AMOUNT_MISMATCH_EVENT } from "@/lib/whop-amount-guard";
import { PENDING_REVOKE_USER } from "@/lib/whop-pending-revoke";
import { sendRedditConversion } from "@/lib/reddit-capi";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/whop/checkout/verify — deterministic grant when a PAID buyer
 * returns from Whop (2026-09-20 Wave 1, [name]-directed).
 *
 * WHY: /checkout/success for paid tiers used to poll /api/auth/me and trust
 * the webhook alone. Whop's documented delivery schedule retries with delays
 * up to 12h, and on 2026-09-17 a real delivery landed ~3h late — the buyer,
 * still showing free on return, paid AGAIN. This route closes that blind
 * spot the same way the trial's /api/whop/trial/verify does: read the buyer's
 * Whop membership + payment SERVER-SIDE via the API and grant immediately if
 * the money is real. The webhook remains the backstop.
 *
 * IDEMPOTENCY (the important part): the verify route claims
 * processed_webhook_events(provider='whop', event_id=<payment id>) — the
 * SAME key the webhook grant claims. So whichever path runs first wins and
 * the other acks as a duplicate; one payment can never extend twice. If the
 * charge is still settling (no 'paid' payment on the ledger yet), we return
 * granted:false and the success page keeps polling — the webhook lands later.
 *
 * GRANT SEMANTICS: shared extendOrInsertWhopSubscription helper (extension,
 * not overwrite). No trial logic here — this route only handles the paid
 * one-time tiers (first_month_19 / first_3mo_27 / premium_pass_guaranteed).
 *
 * 2026-09-21 HARDENING (Fixes 3+4):
 *   - Buyer→payment tie resolves through THREE steps, not metadata alone:
 *       1. membership metadata match (unchanged, the primary)
 *       2. membership email match: case-insensitive exact match between the
 *          Whop member email and users.email; REFUSED as ambiguous when the
 *          email maps to multiple memberships or multiple user rows
 *       3. payment_events fallback: a webhook_received row within 48h whose
 *          email_hash matches the buyer email (salted hash, same
 *          PAYMENT_EVENTS_SALT scheme the webhook writes), recorded for a
 *          payment.succeeded delivery with a pay_ id and a tier that is
 *          unknown or the requested one. Since 2026-10-16 (Whop review G1)
 *          the grant also needs GET /payments/{id} to say paid, not
 *          refunded, on the tier's plan. On a hit the grant runs and the
 *          row's user_id is backfilled.
 *   - A payment that plausibly exists but cannot be tied returns
 *     {granted:false, reason:"payment_unmatched", payment_ref} instead of a
 *     blanket membership_not_found, so the success page can show the honest
 *     "we will email you and unlock you" state.
 *   - Both Whop ledgers page through the shared paginateWhopLedger helper
 *     (5 pages / 3s budget) instead of one fixed page; a truncated scan is
 *     Sentry-flagged (whop_ledger_truncated) and NEVER reported as
 *     payment_not_found.
 */

// Every tier a returning buyer may be granted for: today's plans and the v2
// plans, whatever PRICING_V2_ENABLED says now (a buyer who opened Whop before
// a flip returns after it). src/lib/pricing-v2/offer.ts.
const LIVE_TIERS = GRANTABLE_TIERS;

// Whop membership statuses we treat as "access is live" (mirrors trial/verify).
const VALID_STATUSES = new Set(["active", "trialing", "completed"]);

const PAYMENT_WINDOW_MS = 48 * 3600_000;

/** The only webhook delivery that can stand for a paid charge in step 3b. */
const SUCCEEDED_EVENT = "payment.succeeded";
/** At most this many Whop payment re-reads per verify call (step 3b). */
const FALLBACK_MAX_REREADS = 3;

type FallbackRow = {
  id?: number | null;
  payment_id: string | null;
  tier: string | null;
  metadata?: unknown;
};

/**
 * Step 3b row rule (also enforced in the query): a payment.succeeded
 * delivery with a pay_ id whose tier is unknown or the requested one.
 */
function isSucceededFallbackRow(row: FallbackRow, tier: string): boolean {
  if (typeof row.payment_id !== "string" || !row.payment_id.startsWith("pay_")) return false;
  if (rec(row.metadata).whop_event !== SUCCEEDED_EVENT) return false;
  return row.tier === null || row.tier === tier;
}

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}
function str(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  return null;
}

interface PlanMembership {
  id: string;
  /** null when the row does not name its plan. */
  planId: string | null;
  metaUserId: string | null;
  email: string | null;
  valid: boolean;
  status: string | null;
}

function parseMembership(m: unknown): PlanMembership {
  const d = rec(m);
  const plan = rec(d.plan);
  const metadata = rec(d.metadata);
  const member = rec(d.member);
  return {
    id: str(d.id) ?? "",
    planId: str(plan.id) ?? str(d.plan_id) ?? (typeof d.plan === "string" ? d.plan : null),
    metaUserId: str(metadata.medpruef_user_id) ?? str(metadata.user_id),
    email: str(member.email) ?? str(d.member_email) ?? str(d.email),
    valid: d.valid === true || d.valid === "true",
    status: str(d.status),
  };
}

interface PlanPayment {
  id: string;
  /** The membership (mem_) the payment belongs to; member.id is the mber_ record. */
  membershipId: string | null;
  status: string | null;
  /** Whop marks the charge refunded or disputed: never grant on it. */
  refunded: boolean;
  createdAtMs: number | null;
  /** Lowest amount any Whop field reports (a coupon shows in final_amount); null when none. */
  amountCents: number | null;
  /** ISO currency Whop reports for the charge; null when absent. */
  currency: string | null;
  /** Gross charge for the amount guard (chargedAmountCents); null when absent. */
  chargedCents: number | null;
  /** ch_ checkout configuration of the payment (ledger proof under WHOP_LEDGER_MATCH=enforce). */
  checkoutConfigId: string | null;
  /** Gross captured amount for display and conversion only; null when absent. */
  capturedCents: number | null;
}

function parsePayment(p: unknown): PlanPayment | null {
  const d = rec(p);
  const id = str(d.id);
  if (!id) return null;
  const createdRaw = d.created_at ?? d.createdAt ?? null;
  const createdMs =
    typeof createdRaw === "number"
      ? createdRaw > 1e12
        ? createdRaw
        : createdRaw * 1000
      : typeof createdRaw === "string"
        ? Date.parse(createdRaw)
        : NaN;
  return {
    id,
    membershipId:
      extractWhopPayment(p).membershipId ??
      (str(d.member_id)?.startsWith("mem_") ? str(d.member_id) : null),
    status: str(d.status),
    refunded: looksRefunded(p),
    createdAtMs: Number.isFinite(createdMs) ? createdMs : null,
    amountCents: paidAmountCents(d),
    currency: str(d.currency),
    chargedCents: chargedAmountCents(d),
    checkoutConfigId: extractWhopPayment(p).checkoutConfigId,
    capturedCents: capturedChargeCents(d),
  };
}

/** Paginated membership scan for a plan (Fix 4: no more single 50-row page). */
async function fetchPlanMemberships(
  apiKey: string,
  query: string
): Promise<{ rows: unknown[]; truncated: boolean }> {
  return paginateWhopLedger({
    apiKey,
    endpoint: "memberships",
    query,
    cutoffMs: Date.now() - PAYMENT_WINDOW_MS,
    tag: "checkout_verify.memberships",
  });
}

/** Paginated company payment scan (Fix 4: no more single 100-row page). */
async function fetchRecentPayments(apiKey: string): Promise<{
  rows: unknown[];
  truncated: boolean;
}> {
  return paginateWhopLedger({
    apiKey,
    endpoint: "payments",
    query: `account_id=${encodeURIComponent(process.env.WHOP_COMPANY_ID ?? "")}`,
    cutoffMs: Date.now() - PAYMENT_WINDOW_MS,
    tag: "checkout_verify.payments",
  });
}

export async function POST(req: NextRequest) {
  const guard = await requireUser(req);
  if ("error" in guard) return guard.error;
  const { userId } = guard;
  const sb = getServiceClient({ fastFail: false });

  // Rate-limit the API-touching path (mirror the trial POST).
  const gate = checkRateLimit({ key: rateKey("whop-verify", userId), limit: 10, windowMs: 60_000 });
  if (!gate.allowed) {
    return NextResponse.json(
      { error: "Too many requests, please wait a moment." },
      { status: 429, headers: rateLimitHeaders(gate, { limit: 10 }) }
    );
  }

  let tier = "";
  // Extension of active Pro (a21): the end date the learner had when the
  // checkout started. Access that was already active proves nothing until
  // the end date moves past it; the webhook applies the extension.
  let extendsFromMs: number | null = null;
  try {
    const body = await req.json().catch(() => ({}));
    tier = String(body?.tier || "");
    // Ignored while extensions are off (default): no checkout carries one.
    const from = whopExtensionsEnabled() && typeof body?.extends_from === "string" ? Date.parse(body.extends_from) : NaN;
    extendsFromMs = Number.isFinite(from) ? from : null;
  } catch {
    tier = "";
  }
  const extensionApplied = (expiresAt: string | null | undefined) =>
    extendsFromMs === null || expiresAt == null || (Number.isFinite(Date.parse(expiresAt)) && Date.parse(expiresAt) > extendsFromMs);

  if (!LIVE_TIERS.has(tier) || !TIERS[tier]) {
    await logPaymentEvent(sb, {
      event: "grant_failed",
      userId,
      tier: tier || null,
      reason: "unrecognized_event",
      metadata: { source: "checkout_verify", ok: false, cause: "unknown_tier" },
    });
    return NextResponse.json({ granted: false, reason: "unknown_tier" }, { status: 400 });
  }

  try {
    // A subscription may have landed before a failed denormalized-user write.
    // Repair that same window before querying the provider or claiming again.
    const repaired = await repairWhopUserAccess(sb, userId);
    if (repaired.granted && extendsFromMs === null) return NextResponse.json({ ...repaired, already: true, paid_after_checkout: await paidAfterCheckout(sb, userId) });
    // Already Pro? Report success so the UI proceeds.
    const { data: user } = await sb
      .from("users")
      .select("tier, tier_expires_at, email")
      .eq("id", userId)
      .maybeSingle();
    // a-pricing-v2: access that only comes from the no-card reverse trial is
    // not a purchase; scan Whop for the payment instead of answering "already".
    if (user && isPaidTier(user.tier, user.tier_expires_at) && (await accessIsReverseTrialOnly(sb, userId, new Date(), (user.tier_expires_at as string | null) ?? null)) !== true) {
      // An extension is granted by the webhook on the same payment-id claim;
      // until the end date moves, report it as still being applied (no scan:
      // an older membership on the same plan must not be read as this one).
      if (!extensionApplied(user.tier_expires_at)) {
        return NextResponse.json({ granted: false, reason: "extension_pending", tier_expires_at: user.tier_expires_at ?? null });
      }
      return NextResponse.json({
        granted: true,
        already: true,
        tier_expires_at: user.tier_expires_at ?? null,
        paid_after_checkout: await paidAfterCheckout(sb, userId),
      });
    }
    const buyerEmail = (user?.email as string | null) ?? null;

    const apiKey = process.env.WHOP_API_KEY || process.env.WHOP_APP_API_KEY;
    if (!apiKey) {
      Sentry.captureMessage("WHOP_API_KEY not set — checkout verify unavailable", "error");
      return NextResponse.json({ granted: false, reason: "provider_unavailable" }, { status: 200 });
    }

    const planId = tierToWhopPlan(tier);
    if (!planId) {
      Sentry.captureMessage(`WHOP_PLAN_* not set for tier ${tier} — checkout verify unavailable`, "error");
      await logPaymentEvent(sb, {
        event: "grant_failed",
        userId,
        tier,
        reason: "plan_not_configured",
        metadata: { source: "checkout_verify", ok: false, status: 503 },
      });
      return NextResponse.json({ granted: false, reason: "plan_not_configured" }, { status: 200 });
    }

    // Whop v1 refuses a memberships list without company_id: no company id,
    // no scan (same answer as a missing key).
    const planQuery = whopPlanQuery(planId);
    if (!planQuery) {
      Sentry.captureMessage("WHOP_COMPANY_ID not set — checkout verify unavailable", "error");
      return NextResponse.json({ granted: false, reason: "provider_unavailable" }, { status: 200 });
    }

    // 1. Find THIS user's membership on the tier's plan. Metadata match first;
    //    then the email fallback (Fix 3a). Never grant off an ambiguous tie.
    const list = await fetchPlanMemberships(apiKey, planQuery).catch((err) => {
      console.error("[whop/checkout/verify] memberships fetch", err);
      Sentry.captureException(err, { tags: { route: "whop/checkout/verify", step: "fetch_memberships" } });
      return null;
    });
    if (list === null) {
      return NextResponse.json({ granted: false, reason: "provider_unavailable" }, { status: 200 });
    }
    // Keep only rows on this tier's plan (a key that ignores plan_ids must not
    // let a membership on another plan, e.g. the trial, stand in for a paid
    // tier) and one row per membership id (the ledger can repeat a row).
    const parsed = dedupeById(
      list.rows.map(parseMembership).filter((m) => m.id && m.planId === planId)
    );
    const mine =
      parsed
        .filter((m) => m.metaUserId === userId)
        .find((m) => m.valid || (m.status ? VALID_STATUSES.has(m.status) : true)) ?? null;

    if (!mine) {
      const resolved = await resolveMembershipByEmailMatch(sb, {
        apiKey,
        planId,
        tier,
        userId,
        buyerEmail,
        parsed,
        membershipsTruncated: list.truncated,
      });

      if (resolved.kind === "resolved_payment") {
        // Fix 3: the payment is tied by email (membership email match or the
        // payment_events fallback); grant through the single grant entry.
        const granted = await grantFromPaymentEventRow(sb, {
          userId,
          buyerEmail,
          tier,
          planId,
          paymentId: resolved.paymentId,
          eventRowId: resolved.eventRowId,
          amountCents: resolved.amountCents ?? null,
          currency: resolved.currency ?? null,
          chargedCents: resolved.chargedCents ?? null,
          capturedCents: resolved.capturedCents ?? null,
          membershipId: resolved.membershipId ?? null,
          checkoutConfigId: resolved.checkoutConfigId ?? null,
          source: resolved.source,
        });
        return NextResponse.json(
          { ...granted, amount_cents: displayChargedCents({ tier, planId, capturedCents: resolved.capturedCents, currency: resolved.currency }), tier },
          { status: 200 }
        );
      }
      if (resolved.kind === "membership_payment_pending") {
        // Same answer as the metadata path with a valid membership and no paid
        // row yet: the page keeps polling and the second-checkout guard holds.
        return NextResponse.json({ granted: false, reason: "payment_not_found", settled: false }, { status: 200 });
      }
      if (resolved.kind === "payment_unmatched") {
        await logPaymentEvent(sb, {
          event: "grant_failed",
          userId,
          email: buyerEmail,
          tier,
          planId,
          paymentId: resolved.paymentId ?? null,
          reason: "unmapped",
          matched: false,
          metadata: {
            source: "checkout_verify",
            cause: resolved.cause ?? "payment_unmatched",
            ok: false,
          },
        });
        return NextResponse.json({
          granted: false,
          reason: "payment_unmatched",
          payment_ref: resolved.paymentId ?? null,
        });
      }
      console.info(
        `[whop/checkout/verify] no valid membership for user=${userId} plan=${planId} (scanned ${parsed.length})`
      );
      const settled = await recordVerifiedAbsent(sb, userId, tier);
      return NextResponse.json({ granted: false, reason: "membership_not_found", settled }, { status: 200 });
    }

    // 2. Resolve the PAYMENT for this membership (the cross-path idempotency
    //    key the webhook grant also claims). Only a 'paid' payment grants.
    const payments = await fetchRecentPayments(apiKey).catch((err) => {
      console.error("[whop/checkout/verify] payments fetch", err);
      Sentry.captureException(err, { tags: { route: "whop/checkout/verify", step: "fetch_payments" } });
      return null;
    });
    if (payments === null) {
      return NextResponse.json({ granted: false, reason: "provider_unavailable" }, { status: 200 });
    }
    const cutoff = Date.now() - PAYMENT_WINDOW_MS;
    const payment = payments.rows
      .map(parsePayment)
      .find(
        (p): p is PlanPayment =>
          p !== null &&
          Boolean(p.id) &&
          p.membershipId === mine.id &&
          p.status === "paid" &&
          !p.refunded &&
          p.createdAtMs !== null &&
          p.createdAtMs >= cutoff
      );

    if (!payment) {
      if (payments.truncated) {
        // Fix 4: a partial scan must NEVER be reported as payment_not_found —
        // the buyer's payment may sit beyond the scanned pages.
        Sentry.captureMessage(
          "whop_ledger_truncated: checkout_verify payments scan hit the cap; reporting payment_unmatched instead of payment_not_found",
          "warning"
        );
        return NextResponse.json({
          granted: false,
          reason: "payment_unmatched",
          payment_ref: null,
          truncated: true,
        });
      }
      // Charge still settling (or the webhook already granted and this scan
      // predates the ledger row). The page keeps polling; the webhook is the
      // backstop. Whop already shows a valid membership here, so this is
      // never a verified "no payment": the second-checkout guard is not
      // released and the page stays pending (issue 7 review P1).
      return NextResponse.json({ granted: false, reason: "payment_not_found", settled: false }, { status: 200 });
    }
    const paymentId = payment.id;

    // a-whop-grant-amount-guard (G2): EUR and at least 80 percent of the tier
    // price, or (enforce) the payment is held for a manual grant, unclaimed.
    if (await amountHeld(sb, {
      paymentId, userId, buyerEmail, tier, planId,
      paidCents: payment.chargedCents, currency: payment.currency, source: "checkout_verify",
    })) {
      return NextResponse.json({ granted: false, reason: "payment_unmatched", payment_ref: paymentId, held: "amount_mismatch" }, { status: 200 });
    }

    // a-u0-trust-1119 (review M2): under WHOP_LEDGER_MATCH=enforce the page
    // grants only a payment whose ch_ id our ledger shows this learner opened
    // for this tier (membership metadata is buyer-controlled); otherwise the
    // webhook decides with the full rule. Unclaimed either way.
    const ledgerProof = ledgerMatchMode() === "enforce" ? await verifyLedgerProof(sb, { userId, tier, checkoutConfigId: payment.checkoutConfigId }) : "ok";
    if (ledgerProof === "unavailable") return NextResponse.json({ granted: false, reason: "db_error" }, { status: 200 });
    if (ledgerProof === "refused") {
      return NextResponse.json({ granted: false, reason: "payment_unmatched", payment_ref: paymentId, held: "ledger_mismatch" }, { status: 200 });
    }

    // a-fo-09: a refund or dispute of this payment arrived first. Never grant
    // (WHOP_PENDING_REVOKE; "clear" with the flag off). The buyer sees the
    // unmatched state with a support reference.
    const revokeGuard = await pendingRevokeGuard(sb, paymentId);
    if (revokeGuard === "unavailable") return NextResponse.json({ granted: false, reason: "db_error" }, { status: 200 });
    if (revokeGuard === "withheld") {
      return NextResponse.json({ granted: false, reason: "payment_unmatched", payment_ref: paymentId, withheld: "refunded_before_grant" }, { status: 200 });
    }

    // 3. Claim the payment id (same key the webhook grant uses). If the
    //    webhook already granted, this 23505s → return the current state.
    const { data: claim, error: claimErr } = await sb
      .from("processed_webhook_events")
      .insert({
        provider: "whop",
        event_id: paymentId,
        payload: { claimed_at: new Date().toISOString(), source: "checkout_verify" },
      })
      .select("event_id")
      .maybeSingle();

    if (claimErr && (claimErr as { code?: string }).code !== "23505") {
      Sentry.captureException(claimErr, { tags: { route: "whop/checkout/verify", step: "claim" } });
      return NextResponse.json({ granted: false, reason: "db_error" }, { status: 200 });
    }
    if (!claim) {
      const { data: u2 } = await sb
        .from("users")
        .select("tier, tier_expires_at")
        .eq("id", userId)
        .maybeSingle();
      return NextResponse.json({
        granted: isPaidTier(u2?.tier, u2?.tier_expires_at),
        already: true,
        tier_expires_at: (u2?.tier_expires_at as string | null) ?? null,
      });
    }

    // 4. Grant: extend-or-insert + user tier reconcile (never shortens).
    const tierDef = TIERS[tier];
    const grant = await extendOrInsertWhopSubscription(sb, {
      userId,
      tier,
      paymentId,
      amountCents: tierDef?.priceCents ?? null,
      currency: "EUR",
      membershipId: mine.id,
      planId,
    });
    if (grant.mode === "failed") {
      Sentry.captureException(new Error(grant.error ?? "grant failed"), {
        tags: { route: "whop/checkout/verify", step: "grant" },
        extra: { userId, tier, paymentId },
      });
      await logPaymentEvent(sb, {
        event: "grant_failed",
        userId,
        email: buyerEmail,
        tier,
        planId,
        paymentId,
        amountCents: tierDef?.priceCents ?? null,
        reason: "db_error",
        matched: true,
        metadata: { step: "extend_or_insert", source: "checkout_verify", ok: false },
      });
      // Fix 2: the write failed after the claim was taken — release it so the
      // webhook (or a later verify) can re-grant instead of deduping against
      // a stale claim that burned the payment id.
      await releaseWhopClaim(sb, paymentId);
      return NextResponse.json({ granted: false, reason: "db_error" }, { status: 200 });
    }

    if (grant.replayed) {
      const repaired = await repairWhopUserAccess(sb, userId);
      return NextResponse.json({ ...repaired, already: true });
    }
    try {
      if (!grant.entitlementReconciled) await reconcileUserTierPro(sb, userId, grant.expiresAt);
    } catch (userErr) {
      Sentry.captureException(userErr, { tags: { route: "whop/checkout/verify", step: "user_update" } });
      return NextResponse.json({ granted: false, reason: "entitlement_pending" }, { status: 200 });
    }

    try {
      await sb.from("user_events").insert({
        user_id: userId,
        event_type: "whop_subscription_activated",
        event_data: {
          source: "checkout_verify",
          payment_id: paymentId,
          membership_id: mine.id,
          tier,
          expires_at: grant.expiresAt,
          mode: grant.mode,
        },
      });
    } catch {
      /* non-blocking */
    }

    // Referral exam-reward: a paid whop-card subscription row now exists (the
    // card-trial signal), so a referee whose activity already cleared the bar
    // qualifies here too. Best-effort, never-throw.
    try {
      await qualifyReferralOnActivity(sb, userId);
    } catch (referralErr) {
      console.error("[whop/checkout/verify] referral exam-reward qualification:", referralErr);
    }

    await logPaymentEvent(sb, {
      event: "grant_succeeded",
      userId,
      email: buyerEmail,
      tier,
      planId,
      paymentId,
      amountCents: tierDef?.priceCents ?? null,
      currency: "EUR",
      matched: true,
      metadata: {
        source: "checkout_verify",
        membership_status: mine.status,
        mode: grant.mode,
        previous_expires_at: grant.previousExpiresAt,
        expires_at: grant.expiresAt,
        ok: true,
      },
    });

    // a-mentor-open: referral mentor credits on the referee's first paid
    // charge, after grant_succeeded, with the amount Whop reported (null never
    // rewards; the webhook's delivery then decides). Deferred, never throws.
    const paidCents = payment.amountCents;
    await afterResponse("referral-mentor-credits", async () => {
      await rewardReferrerOnFirstCharge(sb, { refereeId: userId, paymentId, amountCents: paidCents, via: "checkout_verify", referrerAdmitted: (id) => mentorOpenForAccount(sb, id) });
    });

    const shownCents = displayChargedCents({ tier, planId, capturedCents: payment.capturedCents, currency: payment.currency });
    if (shownCents != null && shownCents > 0) {
      void sendRedditConversion({
        trackingType: "Purchase",
        conversionId: paymentId,
        email: buyerEmail,
        valueDecimal: shownCents / 100,
        currency: "EUR",
        externalId: userId,
      });
    }

    return NextResponse.json({
      granted: true,
      tier,
      payment_ref: paymentId,
      amount_cents: shownCents,
      tier_expires_at: grant.expiresAt,
    });
  } catch (err) {
    console.error("[whop/checkout/verify]", err);
    Sentry.captureException(err, { tags: { route: "whop/checkout/verify", step: "unexpected" } });
    return NextResponse.json({ granted: false, reason: "error" }, { status: 200 });
  }
}

type EmailResolution =
  | { kind: "resolved_payment"; paymentId: string; eventRowId: number | null; amountCents?: number | null; currency?: string | null; chargedCents?: number | null; capturedCents?: number | null; membershipId?: string | null; checkoutConfigId?: string | null; source: "checkout_verify_email" | "checkout_verify_fallback" }
  | { kind: "payment_unmatched"; paymentId: string | null; cause: string }
  | { kind: "membership_payment_pending" }
  | { kind: "none" };

/**
 * Fix 3: buyer→payment tie resolution when the membership metadata match
 * fails. Runs AFTER the metadata attempt, BEFORE any "not found" answer.
 * Pure resolution: the caller performs the actual grant (single claim +
 * extend-or-insert path) so no branch can double-grant.
 */
async function resolveMembershipByEmailMatch(
  sb: ReturnType<typeof getServiceClient>,
  args: {
    apiKey: string;
    planId: string;
    tier: string;
    userId: string;
    buyerEmail: string | null;
    parsed: PlanMembership[];
    membershipsTruncated: boolean;
  }
): Promise<EmailResolution> {
  // 3a. Membership email match: case-insensitive exact equality between the
  // Whop member email and users.email. Ambiguity (multiple memberships or
  // multiple user rows sharing the email) refuses to grant.
  if (args.buyerEmail) {
    const { data: sameEmailUsers } = await sb
      .from("users")
      .select("id")
      .ilike("email", escapeLikeForPostgrest(args.buyerEmail));
    const userCount = (sameEmailUsers ?? []).length;
    const emailCandidates = dedupeById(args.parsed).filter(
      (m) =>
        m.email &&
        m.email.trim().toLowerCase() === args.buyerEmail?.trim().toLowerCase() &&
        // 2026-10-02: never claim a membership whose metadata names ANOTHER
        // MedPrüf account (the Whop payer email can belong to a different
        // account than the subscriber, e.g. the Mezoo/Bader case).
        (!m.metaUserId || m.metaUserId === args.userId) &&
        (m.valid || (m.status ? VALID_STATUSES.has(m.status) : true))
    );
    if (emailCandidates.length === 1 && userCount <= 1) {
      const mine = emailCandidates[0];
      const payments = await fetchRecentPayments(args.apiKey).catch((err) => {
        console.error("[whop/checkout/verify] payments fetch (email fallback)", err);
        Sentry.captureException(err, { tags: { route: "whop/checkout/verify", step: "fetch_payments_email_fallback" } });
        return null;
      });
      if (payments !== null) {
        const cutoff = Date.now() - PAYMENT_WINDOW_MS;
        const payment = payments.rows
          .map(parsePayment)
          .find(
            (p): p is PlanPayment =>
              p !== null &&
              Boolean(p.id) &&
              p.membershipId === mine.id &&
              p.status === "paid" &&
          !p.refunded &&
              p.createdAtMs !== null &&
              p.createdAtMs >= cutoff
          );
        if (payment) {
          return { kind: "resolved_payment", paymentId: payment.id, eventRowId: null, amountCents: payment.amountCents, currency: payment.currency, chargedCents: payment.chargedCents, capturedCents: payment.capturedCents, checkoutConfigId: payment.checkoutConfigId, source: "checkout_verify_email" };
        }
        if (payments.truncated) {
          Sentry.captureMessage(
            "whop_ledger_truncated: checkout_verify payments scan (email fallback) hit the cap",
            "warning"
          );
          return { kind: "payment_unmatched", paymentId: null, cause: "ledger_truncated" };
        }
      }
      // Whop shows this buyer's valid membership: a missing (still settling)
      // payment or a failed payments read is never a verified "no payment".
      return { kind: "membership_payment_pending" };
    }
    if (emailCandidates.length > 1 || userCount > 1) {
      Sentry.captureMessage(
        `checkout_verify email match ambiguous (memberships=${emailCandidates.length}, users=${userCount}) for plan=${args.planId} — refusing to grant`,
        "warning"
      );
      return { kind: "payment_unmatched", paymentId: null, cause: "email_ambiguous" };
    }
  }

  // 3b. payment_events fallback: a webhook_received row within 48h with
  // user_id IS NULL and THIS buyer's salted email hash. The webhook writes
  // that row for EVERY verified delivery (payment.failed, refunds and
  // membership events included), so a row is only a hint: it must be a
  // payment.succeeded delivery with a pay_ id and a tier that is unknown or
  // the requested one (no amount-only match: stored amounts are net and a
  // declined EUR 19 charge carries the same 1900), and Whop's own current
  // record of that payment (GET /payments/{id}) must say paid, not refunded,
  // on this tier's plan (a-whop-verify-fallback-guard, Whop review G1).
  if (args.buyerEmail) {
    const emailHash = hashEmail(args.buyerEmail);
    if (emailHash) {
      const since = new Date(Date.now() - PAYMENT_WINDOW_MS).toISOString();
      const { data: rows, error: rowsErr } = await sb
        .from("payment_events")
        .select("id, payment_id, tier, amount_cents, event, metadata")
        .eq("event", "webhook_received")
        .eq("metadata->>whop_event", SUCCEEDED_EVENT)
        .like("payment_id", "pay_%")
        .is("user_id", null)
        .eq("email_hash", emailHash)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(10);
      // An unreadable funnel is never a verified "no payment".
      if (rowsErr) return { kind: "payment_unmatched", paymentId: null, cause: "fallback_db_error" };
      const seen = new Set<string>();
      const candidates = ((rows ?? []) as FallbackRow[])
        .filter((row) => isSucceededFallbackRow(row, args.tier))
        .filter((row) => (seen.has(row.payment_id as string) ? false : (seen.add(row.payment_id as string), true)))
        .slice(0, FALLBACK_MAX_REREADS);
      let refusal: string | null = null;
      let refusedId: string | null = null;
      for (const candidate of candidates) {
        const paymentId = candidate.payment_id as string;
        const check = await checkWhopPaymentForGrant({
          paymentId,
          planId: args.planId,
          userId: args.userId,
          apiKey: args.apiKey,
        });
        // Reviewer P2: a membership already pinned on another account's row
        // stays that account's (renewals, refunds and cancels route by the
        // pin); never move it here through an email match.
        if (check.ok && check.membershipId) {
          // Same rule as 3a (2026-10-02 Mezoo/Bader): a membership whose own
          // metadata names ANOTHER MedPrüf account is that account's, even
          // when the payment record carries no owner.
          const membershipId = check.membershipId;
          if (args.parsed.some((m) => m.id === membershipId && m.metaUserId && m.metaUserId !== args.userId)) {
            refusal ??= "membership_other_account";
            refusedId ??= paymentId;
            continue;
          }
          const pinned = await membershipPinnedElsewhere(sb, check.membershipId, args.userId);
          if (pinned !== "no") {
            refusal ??= pinned === "yes" ? "membership_other_account" : "db_error";
            refusedId ??= paymentId;
            continue;
          }
        }
        if (check.ok) {
          return {
            kind: "resolved_payment",
            paymentId,
            eventRowId: candidate.id ?? null,
            // What Whop reports the buyer paid (referral mentor credits only).
            amountCents: check.amountCents,
            currency: check.currency,
            chargedCents: check.chargedCents,
            capturedCents: check.capturedCents,
            membershipId: check.membershipId,
            checkoutConfigId: check.checkoutConfigId,
            source: "checkout_verify_fallback",
          };
        }
        refusal ??= check.reason;
        refusedId ??= paymentId;
      }
      if (refusal) {
        if (shouldReportFallbackRefusal(refusedId as string)) {
          Sentry.captureMessage(`checkout_verify fallback refused a payment.succeeded row: ${refusal}`, {
            level: "warning",
            tags: { route: "whop/checkout/verify", step: "fallback_reread", cause: refusal },
          });
        }
        return { kind: "payment_unmatched", paymentId: refusedId, cause: `fallback_${refusal}` };
      }
    }
  }

  // Plausibility probe: does ANY payment-funnel row from the last 48h suggest
  // money moved for this buyer? If yes: payment_unmatched, not
  // membership_not_found.
  const emailHash = hashEmail(args.buyerEmail);
  if (emailHash) {
    const since = new Date(Date.now() - PAYMENT_WINDOW_MS).toISOString();
    const { data: probe } = await sb
      .from("payment_events")
      .select("payment_id")
      .in("event", ["webhook_received", "grant_failed"])
      .eq("email_hash", emailHash)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(1);
    const row = (probe ?? [])[0] as { payment_id?: string | null } | undefined;
    if (row) {
      return { kind: "payment_unmatched", paymentId: row.payment_id ?? null, cause: "funnel_row_unresolved" };
    }
  }
  if (args.membershipsTruncated) {
    Sentry.captureMessage(
      "whop_ledger_truncated: checkout_verify memberships scan hit the cap; reporting payment_unmatched instead of membership_not_found",
      "warning"
    );
    return { kind: "payment_unmatched", paymentId: null, cause: "ledger_truncated" };
  }
  return { kind: "none" };
}

/** Is this mem_ pinned on a subscriptions row of another account? "error" = unreadable. */
async function membershipPinnedElsewhere(
  sb: ReturnType<typeof getServiceClient>,
  membershipId: string,
  userId: string,
): Promise<"yes" | "no" | "error"> {
  const { data, error } = await sb
    .from("subscriptions")
    .select("user_id")
    .eq("whop_membership_id", membershipId)
    .neq("user_id", userId)
    .limit(1);
  if (error) return "error";
  return ((data ?? []) as Array<{ user_id: string | null }>).some((r) => r.user_id && r.user_id !== userId) ? "yes" : "no";
}

/** One Sentry warning per refused payment id per instance and hour (the page polls). */
const fallbackRefusalReported = new Map<string, number>();
function shouldReportFallbackRefusal(paymentId: string, now = Date.now()): boolean {
  const last = fallbackRefusalReported.get(paymentId);
  if (last !== undefined && now - last < 3600_000) return false;
  if (fallbackRefusalReported.size > 500) fallbackRefusalReported.clear();
  fallbackRefusalReported.set(paymentId, now);
  return true;
}

/**
 * a-whop-grant-amount-guard: true when the payment must not grant (enforce and
 * a mismatch). Alerts once per payment across paths; the grant_failed funnel
 * row is written by the sighting that raised the alert (the page polls).
 */
async function amountHeld(
  sb: ReturnType<typeof getServiceClient>,
  a: { paymentId: string; userId: string; buyerEmail: string | null; tier: string; planId: string; paidCents: number | null; currency: string | null; source: string },
): Promise<boolean> {
  const decision = decideAmountGuard({ tier: a.tier, planId: a.planId, paidCents: a.paidCents, currency: a.currency });
  if (!decision.mismatch) return false;
  const held = decision.action === "hold";
  const { alerted } = await alertAmountMismatch(sb, {
    paymentId: a.paymentId, userId: a.userId, tier: a.tier, planId: a.planId,
    paidCents: a.paidCents, currency: a.currency, mismatch: decision.mismatch, source: a.source, held,
  });
  if (alerted && held) {
    await logPaymentEvent(sb, {
      event: "grant_failed", userId: a.userId, email: a.buyerEmail, tier: a.tier, planId: a.planId,
      paymentId: a.paymentId, amountCents: a.paidCents, currency: a.currency,
      reason: "amount_mismatch", matched: true,
      metadata: { source: a.source, ok: false, cause: decision.mismatch.cause, price_cents: decision.mismatch.priceCents, min_cents: decision.mismatch.minCents },
    });
  }
  return held;
}

function escapeLikeForPostgrest(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/[%_]/g, (c) => `\\${c}`);
}

/**
 * Single grant entry for the email/payment_events-tied paths: claim the
 * payment id (releasing a stale unmapped webhook claim first when no
 * grant_succeeded row exists for it), extend-or-insert, reconcile, backfill
 * the payment_events row. Returns the response payload for the caller.
 */
async function grantFromPaymentEventRow(
  sb: ReturnType<typeof getServiceClient>,
  args: {
    userId: string;
    buyerEmail: string | null;
    tier: string;
    planId: string;
    paymentId: string;
    eventRowId: number | null;
    /** What Whop charged, when known (referral mentor credits only; null never rewards). */
    amountCents?: number | null;
    /** mem_ membership Whop names for the payment (step 3b re-read), pinned on the row. */
    membershipId?: string | null;
    /** ISO currency Whop reports for the charge (amount guard). */
    currency?: string | null;
    /** Gross charge Whop reports (amount guard, chargedAmountCents). */
    chargedCents?: number | null;
    /** ch_ checkout configuration of the payment (ledger proof under enforce). */
    checkoutConfigId?: string | null;
    /** Gross captured amount (display and conversion value only). */
    capturedCents?: number | null;
    /** Which resolution found the payment (amount guard alert). */
    source?: string;
  }
): Promise<{
  granted: boolean;
  already?: boolean;
  reason?: string;
  payment_ref?: string | null;
  tier_expires_at?: string | null;
}> {
  const tierDef = TIERS[args.tier];

  // a-whop-grant-amount-guard (G2): before any claim release below, so a
  // payment the webhook held (claim kept, no grant_succeeded) is never
  // released and granted here.
  if (await amountHeld(sb, {
    paymentId: args.paymentId, userId: args.userId, buyerEmail: args.buyerEmail, tier: args.tier, planId: args.planId,
    paidCents: args.chargedCents ?? null, currency: args.currency ?? null, source: args.source ?? "checkout_verify_fallback",
  })) {
    return { granted: false, reason: "payment_unmatched", payment_ref: args.paymentId };
  }

  // a-u0-trust-1119 (review M2): the same ledger proof as the main path,
  // before any claim release below.
  if (ledgerMatchMode() === "enforce") {
    const proof = await verifyLedgerProof(sb, { userId: args.userId, tier: args.tier, checkoutConfigId: args.checkoutConfigId ?? null });
    if (proof === "unavailable") return { granted: false, reason: "db_error" };
    if (proof === "refused") return { granted: false, reason: "payment_unmatched", payment_ref: args.paymentId };
  }

  // a-fo-09: the webhook withholds a payment whose refund arrived first and
  // keeps its claim without grant_succeeded, which this fallback would read
  // as stale and release. Check the pending revoke before any release.
  const revokeGuard = await pendingRevokeGuard(sb, args.paymentId);
  if (revokeGuard === "unavailable") return { granted: false, reason: "db_error" };
  if (revokeGuard === "withheld") return { granted: false, reason: "payment_unmatched", payment_ref: args.paymentId };

  // Claim discipline: if the webhook already claimed this payment id, check
  // whether it actually GRANTED (a grant_succeeded row with that payment id).
  // If it did not (stale unmapped claim, the 3b case), release + reclaim.
  let claim: { event_id: string } | null = null;
  for (let attempt = 0; attempt < 2 && !claim; attempt++) {
    if (attempt === 1) {
      // a-whop-grant-amount-guard (reviewer P1): a claim the webhook kept
      // because it HELD the payment (amount or currency) is not stale, even
      // when this path's copy of the payment shows a clean amount: only the
      // admin link releases it.
      const { data: heldRows, error: heldErr } = await sb
        .from("payment_events")
        .select("id")
        .eq("event", "grant_failed")
        .eq("reason", "amount_mismatch")
        .eq("payment_id", args.paymentId)
        .limit(1);
      if (heldErr) return { granted: false, reason: "db_error" };
      if ((heldRows ?? []).length > 0) return { granted: false, reason: "payment_unmatched", payment_ref: args.paymentId };
      // The funnel row is best effort; the held alert row is a second witness.
      const { data: heldAlerts, error: heldAlertErr } = await sb
        .from("user_events")
        .select("id")
        .eq("user_id", PENDING_REVOKE_USER)
        .eq("event_type", AMOUNT_MISMATCH_EVENT)
        .contains("event_data", { payment_id: args.paymentId, held: true })
        .limit(1);
      if (heldAlertErr) return { granted: false, reason: "db_error" };
      if ((heldAlerts ?? []).length > 0) return { granted: false, reason: "payment_unmatched", payment_ref: args.paymentId };
      // a-u0-trust-1119: a first payment the webhook held because it does not
      // match our checkout ledger (enforce) is never released here either.
      const { data: ledgerHeld, error: ledgerHeldErr } = await sb
        .from("payment_events")
        .select("id")
        .eq("event", "grant_failed")
        .eq("reason", "ledger_mismatch")
        .eq("payment_id", args.paymentId)
        .limit(1);
      if (ledgerHeldErr) return { granted: false, reason: "db_error" };
      if ((ledgerHeld ?? []).length > 0) return { granted: false, reason: "payment_unmatched", payment_ref: args.paymentId };
      // Second witness (review L1): the held alert row.
      const { data: ledgerAlerts, error: ledgerAlertErr } = await sb
        .from("user_events")
        .select("id")
        .eq("user_id", PENDING_REVOKE_USER)
        .eq("event_type", LEDGER_MISMATCH_EVENT)
        .contains("event_data", { payment_id: args.paymentId, held: true })
        .limit(1);
      if (ledgerAlertErr) return { granted: false, reason: "db_error" };
      if ((ledgerAlerts ?? []).length > 0) return { granted: false, reason: "payment_unmatched", payment_ref: args.paymentId };
      // Second pass: release the stale claim first (no grant_succeeded).
      const { data: grantedRows } = await sb
        .from("payment_events")
        .select("id")
        .eq("event", "grant_succeeded")
        .eq("payment_id", args.paymentId)
        .limit(1);
      if ((grantedRows ?? []).length === 0) {
        // a-whop-webhook-ack: release only a claim the webhook kept as
        // unmapped, or one with no outcome that is older than
        // WHOP_STALE_CLAIM_MS. A younger claim may be a delivery still
        // granting (or a stranded claim being taken over); a claim with any
        // other outcome (takeover_refused, refunded_before_grant, trial
        // reuse) was refused on purpose and must never be granted here.
        await sb
          .from("processed_webhook_events")
          .delete()
          .eq("provider", "whop")
          .eq("event_id", args.paymentId)
          .or(`payload->>outcome.eq.unmapped,and(processed_at.lt.${new Date(Date.now() - WHOP_STALE_CLAIM_MS).toISOString()},payload->>outcome.is.null)`);
      }
    }
    const res = await sb
      .from("processed_webhook_events")
      .insert({
        provider: "whop",
        event_id: args.paymentId,
        payload: {
          claimed_at: new Date().toISOString(),
          source: "checkout_verify_payment_events_fallback",
        },
      })
      .select("event_id")
      .maybeSingle();
    if (res.error && (res.error as { code?: string }).code !== "23505") {
      Sentry.captureException(res.error, { tags: { route: "whop/checkout/verify", step: "claim_payment_events_fallback" } });
      return { granted: false, reason: "db_error" };
    }
    claim = (res.data as { event_id: string } | null) ?? null;
  }
  if (!claim) {
    // Claimed by a path that genuinely granted (or raced us): report state.
    const { data: u2 } = await sb
      .from("users")
      .select("tier, tier_expires_at")
      .eq("id", args.userId)
      .maybeSingle();
    return {
      granted: isPaidTier(u2?.tier, u2?.tier_expires_at),
      already: true,
      payment_ref: args.paymentId,
      tier_expires_at: (u2?.tier_expires_at as string | null) ?? null,
    };
  }

  const grant = await extendOrInsertWhopSubscription(sb, {
    userId: args.userId,
    tier: args.tier,
    paymentId: args.paymentId,
    amountCents: tierDef?.priceCents ?? null,
    currency: "EUR",
    membershipId: args.membershipId ?? null,
    planId: args.planId,
    holdWithoutMembership: true,
  });
  // a-renew-early: the account has running Whop access on another
  // membership; the webhook grants this payment with its own membership.
  if (grant.mode === "failed" && grant.error === MEMBERSHIP_REQUIRED) {
    await releaseWhopClaim(sb, args.paymentId);
    return { granted: false, reason: "extension_pending", payment_ref: args.paymentId };
  }
  if (grant.mode === "failed") {
    Sentry.captureException(new Error(grant.error ?? "grant failed"), {
      tags: { route: "whop/checkout/verify", step: "grant_payment_events_fallback" },
      extra: { userId: args.userId, tier: args.tier, paymentId: args.paymentId },
    });
    await logPaymentEvent(sb, {
      event: "grant_failed",
      userId: args.userId,
      email: args.buyerEmail,
      tier: args.tier,
      planId: args.planId,
      paymentId: args.paymentId,
      amountCents: tierDef?.priceCents ?? null,
      reason: "db_error",
      matched: true,
      metadata: { step: "extend_or_insert", source: "checkout_verify_payment_events_fallback", ok: false },
    });
    // Fix 2: write failed after the claim — release it so a retry can re-grant.
    await releaseWhopClaim(sb, args.paymentId);
    return { granted: false, reason: "db_error" };
  }
  if (grant.replayed) return { ...(await repairWhopUserAccess(sb, args.userId)), already: true, payment_ref: args.paymentId };
  try {
    if (!grant.entitlementReconciled) await reconcileUserTierPro(sb, args.userId, grant.expiresAt);
  } catch (userErr) {
    Sentry.captureException(userErr, { tags: { route: "whop/checkout/verify", step: "user_update_payment_events_fallback" } });
    return { granted: false, reason: "entitlement_pending", payment_ref: args.paymentId };
  }
  try {
    await sb.from("user_events").insert({
      user_id: args.userId,
      event_type: "whop_subscription_activated",
      event_data: {
        source: "checkout_verify_payment_events_fallback",
        payment_id: args.paymentId,
        tier: args.tier,
        expires_at: grant.expiresAt,
        mode: grant.mode,
      },
    });
  } catch {
    /* non-blocking */
  }
  await logPaymentEvent(sb, {
    event: "grant_succeeded",
    userId: args.userId,
    email: args.buyerEmail,
    tier: args.tier,
    planId: args.planId,
    paymentId: args.paymentId,
    amountCents: tierDef?.priceCents ?? null,
    currency: "EUR",
    matched: true,
    metadata: {
      source: "checkout_verify_payment_events_fallback",
      mode: grant.mode,
      expires_at: grant.expiresAt,
      ok: true,
    },
  });
  const shownCents = displayChargedCents({ tier: args.tier, planId: args.planId, capturedCents: args.capturedCents, currency: args.currency });
  if (shownCents != null && shownCents > 0) {
    void sendRedditConversion({
      trackingType: "Purchase",
      conversionId: args.paymentId,
      email: args.buyerEmail,
      valueDecimal: shownCents / 100,
      currency: "EUR",
      externalId: args.userId,
    });
  }
  // a-mentor-open: referral mentor credits after grant_succeeded (deferred, never throws).
  await afterResponse("referral-mentor-credits", async () => {
    await rewardReferrerOnFirstCharge(sb, { refereeId: args.userId, paymentId: args.paymentId, amountCents: args.amountCents ?? null, via: "checkout_verify_fallback", referrerAdmitted: (id) => mentorOpenForAccount(sb, id) });
  });
  if (args.eventRowId) {
    try {
      await sb.from("payment_events").update({ user_id: args.userId }).eq("id", args.eventRowId);
    } catch (backfillErr) {
      console.error("[whop/checkout/verify] payment_events backfill", backfillErr);
    }
  }
  return { granted: true, payment_ref: args.paymentId, tier_expires_at: grant.expiresAt };
}

/**
 * Release the second-checkout guard only for a settled "no payment" result:
 * once per redirect, after CHECKOUT_SETTLE_MS (see src/lib/checkout-pending.ts).
 * Best-effort: a failed read keeps the guard, which is the safe side.
 * Returns whether the no-payment answer is settled: true only when the
 * release row is present after this call (re-read, because the write is
 * best-effort), null without a redirect row for the tier, false otherwise
 * (a failed read included), so the success page keeps checking.
 */
async function recordVerifiedAbsent(sb: ReturnType<typeof getServiceClient>, userId: string, tier: string): Promise<boolean | null> {
  try {
    const { data, error } = await sb
      .from("payment_events")
      .select("event, created_at, tier, reason")
      .eq("user_id", userId)
      .in("event", ["checkout_redirected", "checkout_failed"])
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return false;
    const events = (data ?? []) as CheckoutEvent[];
    if (!shouldRecordVerifiedAbsent(events, tier)) return noPaymentSettled(events, tier);
    await logPaymentEvent(sb, { event: "checkout_failed", userId, tier, reason: "verified_payment_not_found" });
    const reread = await sb
      .from("payment_events")
      .select("event, created_at, tier, reason")
      .eq("user_id", userId)
      .in("event", ["checkout_redirected", "checkout_failed"])
      .order("created_at", { ascending: false })
      .limit(50);
    if (reread.error) return false;
    return noPaymentSettled((reread.data ?? []) as CheckoutEvent[], tier);
  } catch (err) {
    console.error("[whop/checkout/verify] verified-absent record", err);
    return false;
  }
}

/**
 * Read only (a21 P2): did a grant land for this learner after their latest
 * checkout redirect, within 24 hours? The usual order is the webhook first,
 * so verify answers already:true for a fresh buyer too; the success page
 * keeps the "receipt by email" line in that case and drops it only on a
 * revisit with no new payment. A failed read answers true (keep the line).
 */
async function paidAfterCheckout(sb: ReturnType<typeof getServiceClient>, userId: string): Promise<boolean> {
  try {
    const { data, error } = await sb.from("payment_events").select("event, created_at")
      .eq("user_id", userId).in("event", ["checkout_redirected", "grant_succeeded"])
      .gte("created_at", new Date(Date.now() - 24 * 60 * 60_000).toISOString())
      .order("created_at", { ascending: false }).limit(20);
    if (error) return true;
    const rows = (data ?? []) as Array<{ event: string }>;
    const grant = rows.findIndex((r) => r.event === "grant_succeeded");
    const redirect = rows.findIndex((r) => r.event === "checkout_redirected");
    return grant !== -1 && (redirect === -1 || grant < redirect);
  } catch {
    return true;
  }
}
