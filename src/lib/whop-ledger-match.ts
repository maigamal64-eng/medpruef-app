/**
 * Ledger-matched first payments (a-u0-trust-1119, unit U0 of the Whop
 * embedded checkout spec, review H1).
 *
 * Whop lets a checkout override a configuration's metadata field by field
 * (only the plan is fixed), and our ch_ id is public in the hosted URL. So
 * the payment metadata (medpruef_user_id, tier, sitting, switch_from_membership)
 * is buyer-controlled. Only our own checkout_session_created row in
 * payment_events, written by /api/whop/checkout or /api/whop/trial for the
 * signed-in learner, says who opened that ch_ and for which tier.
 *
 * Rule, FIRST payments (billing_reason subscription_create or one_time) and
 * every other payment whose membership has no DB pin yet (an absent or
 * unknown reason, or a renewal of a membership whose first payment was held,
 * review M1). A renewal of a pinned membership never goes through it: it
 * keeps resolving by its mem_ pin. A payload without a ch_ id asks the Whop
 * membership read for it (review M3).
 *   - the payment names a ch_ id and our ledger has exactly one opener
 *     (user and tier) for it;
 *   - the ledger tier is a known tier, the opener account still exists;
 *   - a metadata user (payment or embedded membership) equals the opener;
 *     a metadata tier equals the ledger tier;
 *   - the plan charged maps to the ledger tier (whopPlanToTier) or equals the
 *     plan id the ledger row recorded; no plan id: the ledger tier stands.
 * On a match the grant reads user, tier, sitting and switch from the ledger
 * row, never from metadata.
 *
 * Mode WHOP_LEDGER_MATCH (server env, read per request):
 *   - "off":     no read, today's path exactly.
 *   - "shadow":  (default) decide, alert once per payment, grant as today.
 *   - "enforce": a mismatch HOLDS the payment (nothing granted, the claim is
 *                kept with outcome ledger_mismatch, Admin > Payments >
 *                Unresolved links it by hand); a match grants from the ledger.
 * Anything else reads as the default.
 *
 * Alert: one per payment through a claim in processed_webhook_events
 * (provider LEDGER_HOLD_CLAIM_PROVIDER, excluded from the deliveries list),
 * then one user_events row `whop_ledger_mismatch` (ids only, never an email),
 * then Sentry. A failed row frees the claim so the next sighting alerts again.
 */
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isKnownTier, whopPlanToTier } from "@/lib/whop";
import { whopMembershipIdOrNull } from "@/lib/whop-ids";
import { PENDING_REVOKE_USER } from "@/lib/whop-pending-revoke";
import { fetchWhopMembership, type WhopMembershipLookup } from "@/lib/whop-buyer";

export type LedgerMatchMode = "off" | "shadow" | "enforce";
export const LEDGER_MATCH_DEFAULT: LedgerMatchMode = "shadow";
export const LEDGER_MISMATCH_EVENT = "whop_ledger_mismatch";
export const LEDGER_HOLD_CLAIM_PROVIDER = "whop_ledger_hold";

export function ledgerMatchMode(env: Record<string, string | undefined> = process.env): LedgerMatchMode {
  const raw = (env.WHOP_LEDGER_MATCH ?? "").trim().toLowerCase();
  return raw === "off" || raw === "shadow" || raw === "enforce" ? raw : LEDGER_MATCH_DEFAULT;
}

/** first = starts a membership, renewal = subscription_cycle, unknown = decide by the pin. */
export type PaymentStart = "first" | "renewal" | "unknown";

export function paymentStartKind(billingReason: string | null | undefined): PaymentStart {
  const r = (billingReason ?? "").trim().toLowerCase();
  if (r === "subscription_cycle") return "renewal";
  if (r === "subscription_create" || r === "one_time") return "first";
  return "unknown";
}

export type LedgerReason =
  | "no_checkout_config"
  | "no_ledger_row"
  | "ledger_ambiguous"
  | "ledger_tier_unknown"
  | "ledger_user_missing"
  | "user_mismatch"
  | "tier_mismatch"
  | "plan_mismatch";

export interface LedgerRow {
  user_id: string | null;
  tier: string | null;
  plan_id: string | null;
  metadata: Record<string, unknown> | null;
}

export interface LedgerPaymentInput {
  checkoutConfigId: string | null;
  planId: string | null;
  metaUserId: string | null;
  membershipMetaUserId: string | null;
  metaTier: string | null;
}

export interface LedgerMatch {
  ok: true;
  userId: string;
  tier: string;
  sittingLastDay: string | null;
  switchFrom: string | null;
}
export type LedgerDecision = LedgerMatch | { ok: false; reason: LedgerReason };

const s = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Pure rule: may this first payment grant, and as whom and which tier? */
export function decideLedgerMatch(input: LedgerPaymentInput, rows: LedgerRow[]): LedgerDecision {
  if (!s(input.checkoutConfigId)) return { ok: false, reason: "no_checkout_config" };
  if (rows.length === 0) return { ok: false, reason: "no_ledger_row" };
  const users = new Set(rows.map((r) => s(r.user_id)));
  const tiers = new Set(rows.map((r) => s(r.tier)));
  if (users.size !== 1 || tiers.size !== 1) return { ok: false, reason: "ledger_ambiguous" };
  const row = rows[0];
  const userId = s(row.user_id);
  if (!userId) return { ok: false, reason: "ledger_ambiguous" };
  const tier = s(row.tier);
  if (!isKnownTier(tier)) return { ok: false, reason: "ledger_tier_unknown" };
  for (const metaUser of [s(input.metaUserId), s(input.membershipMetaUserId)]) {
    if (metaUser && metaUser !== userId) return { ok: false, reason: "user_mismatch" };
  }
  const metaTier = s(input.metaTier);
  if (metaTier && metaTier !== tier) return { ok: false, reason: "tier_mismatch" };
  const planId = s(input.planId);
  if (planId && planId !== s(row.plan_id) && whopPlanToTier(planId) !== tier) {
    return { ok: false, reason: "plan_mismatch" };
  }
  const meta = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  return {
    ok: true,
    userId,
    tier,
    sittingLastDay: s(meta.sitting_last_day),
    switchFrom: whopMembershipIdOrNull(meta.switch_from_membership),
  };
}

type Db = Pick<SupabaseClient, "from">;

export type LedgerCheck =
  /** Off, or a renewal: today's path, nothing read for the rule. */
  | { kind: "not_applicable" }
  | ({ kind: "match" } & Omit<LedgerMatch, "ok">)
  | { kind: "mismatch"; reason: LedgerReason }
  /** A read failed: enforce answers 503 (Whop retries), shadow grants as today. */
  | { kind: "unavailable"; step: "pin" | "ledger" | "user" | "membership" };

/**
 * Run the rule for one payment.succeeded. Never throws. Reads: the pin (not
 * for a subscription_create or one_time payment), the Whop membership only
 * when the payload names no ch_ id, the ledger rows for the ch_ id, the
 * opener's users row.
 */
export async function checkLedgerMatch(
  sb: Db,
  args: LedgerPaymentInput & { billingReason: string | null; membershipId: string | null; mode: LedgerMatchMode },
  deps: { fetchMembership?: (membershipId: string) => Promise<WhopMembershipLookup> } = {},
): Promise<LedgerCheck> {
  if (args.mode === "off") return { kind: "not_applicable" };
  try {
    const pin = whopMembershipIdOrNull(args.membershipId);
    if (paymentStartKind(args.billingReason) !== "first" && pin) {
      const { data, error } = await sb.from("subscriptions").select("id")
        .eq("payment_provider", "whop").eq("whop_membership_id", pin).limit(1);
      if (error) return { kind: "unavailable", step: "pin" };
      if ((data ?? []).length > 0) return { kind: "not_applicable" };
    }
    let ch = s(args.checkoutConfigId);
    if (!ch && pin) {
      // The resolver's step 5 reads the same field; a transient failure lets
      // Whop retry, a refusal leaves the payment without a ch_ id.
      const m = await (deps.fetchMembership ?? fetchWhopMembership)(pin);
      if (!m.ok && (m.status === 0 || m.status >= 500 || m.status === 429)) return { kind: "unavailable", step: "membership" };
      ch = m.ok ? s(m.checkoutConfigId) : null;
    }
    let rows: LedgerRow[] = [];
    if (ch) {
      const { data, error } = await sb.from("payment_events")
        .select("user_id, tier, plan_id, metadata")
        .eq("event", "checkout_session_created").eq("checkout_session_id", ch)
        .order("created_at", { ascending: false }).limit(5);
      if (error) return { kind: "unavailable", step: "ledger" };
      rows = (data ?? []) as LedgerRow[];
    }
    const decision = decideLedgerMatch({ ...args, checkoutConfigId: ch }, rows);
    if (!decision.ok) return { kind: "mismatch", reason: decision.reason };
    const { data: user, error: userError } = await sb.from("users").select("id").eq("id", decision.userId).maybeSingle();
    if (userError) return { kind: "unavailable", step: "user" };
    if (!user) return { kind: "mismatch", reason: "ledger_user_missing" };
    return { kind: "match", userId: decision.userId, tier: decision.tier, sittingLastDay: decision.sittingLastDay, switchFrom: decision.switchFrom };
  } catch {
    return { kind: "unavailable", step: "ledger" };
  }
}

export interface LedgerAlertInput {
  paymentId: string;
  checkoutConfigId: string | null;
  planId: string | null;
  reason: LedgerReason;
  /** true = the grant was held (enforce), false = granted anyway (shadow). */
  held: boolean;
}

/**
 * Record and alert once per payment. Never throws. Returns whether this call
 * raised the alert (false = an earlier sighting already did, or the claim
 * could not be written, in which case Sentry still hears about it).
 */
export async function alertLedgerMismatch(sb: Db, a: LedgerAlertInput): Promise<{ alerted: boolean }> {
  const mode: LedgerMatchMode = a.held ? "enforce" : "shadow";
  const summary = `Whop payment ${a.paymentId} ${a.held ? "HELD" : "granted (shadow)"}: ledger ${a.reason} ` +
    `(checkout ${a.checkoutConfigId ?? "none"}, plan ${a.planId ?? "none"})`;
  const level = a.held ? "error" : "warning";
  try {
    const { data: claim, error: claimErr } = await sb
      .from("processed_webhook_events")
      .insert({ provider: LEDGER_HOLD_CLAIM_PROVIDER, event_id: a.paymentId, payload: { claimed_at: new Date().toISOString(), reason: a.reason, mode } })
      .select("event_id")
      .maybeSingle();
    if (claimErr) {
      if ((claimErr as { code?: string }).code === "23505") return { alerted: false };
      Sentry.captureMessage(`${summary}; alert claim failed: ${String(claimErr.message ?? "").slice(0, 120)}`, level);
      return { alerted: false };
    }
    if (!claim) return { alerted: false };
    const { error: rowErr } = await sb.from("user_events").insert({
      user_id: PENDING_REVOKE_USER,
      event_type: LEDGER_MISMATCH_EVENT,
      event_data: {
        payment_id: a.paymentId,
        checkout_config_id: a.checkoutConfigId,
        plan_id: a.planId,
        reason: a.reason,
        mode,
        held: a.held,
      },
    });
    if (rowErr) {
      // Free the claim so the next sighting (a redelivery) alerts again.
      const { error: freeErr } = await sb.from("processed_webhook_events").delete().eq("provider", LEDGER_HOLD_CLAIM_PROVIDER).eq("event_id", a.paymentId);
      Sentry.captureMessage(
        `${summary}; alert row not written: ${String(rowErr.message ?? "").slice(0, 120)}${freeErr ? "; alert claim stuck, later sightings stay silent" : ""}`,
        level,
      );
      return { alerted: false };
    }
    Sentry.captureMessage(summary, { level, tags: { route: "whop-ledger-match", reason: a.reason, mode } });
    return { alerted: true };
  } catch (err) {
    Sentry.captureMessage(`${summary}; alert threw: ${err instanceof Error ? err.message.slice(0, 120) : "unknown"}`, level);
    return { alerted: false };
  }
}

export type VerifyLedgerProof = "ok" | "refused" | "unavailable";

/**
 * Checkout verify under enforce (review M2): the success page may grant a
 * payment before the webhook sees it, so it needs the same proof: the
 * payment's ch_ id has exactly one opener in our ledger, the caller, for the
 * tier being verified. No ch_ id or any other answer refuses (the webhook
 * stays the backstop and applies the full rule).
 */
export async function verifyLedgerProof(
  sb: Db,
  args: { userId: string; tier: string; checkoutConfigId: string | null },
): Promise<VerifyLedgerProof> {
  const ch = s(args.checkoutConfigId);
  if (!ch) return "refused";
  try {
    const { data, error } = await sb.from("payment_events")
      .select("user_id, tier, plan_id, metadata")
      .eq("event", "checkout_session_created").eq("checkout_session_id", ch)
      .order("created_at", { ascending: false }).limit(5);
    if (error) return "unavailable";
    const d = decideLedgerMatch({ checkoutConfigId: ch, planId: null, metaUserId: args.userId, membershipMetaUserId: null, metaTier: args.tier }, (data ?? []) as LedgerRow[]);
    return d.ok ? "ok" : "refused";
  } catch {
    return "unavailable";
  }
}
