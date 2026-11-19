/** a-lock-dedupe-1119: pure rules for the first-purchase release and the abandoned-return release. */
import { describe, expect, it } from "vitest";
import {
  CHECKOUT_SETTLE_MS, abandonedReturnReleased, firstPurchaseReleaseDecision, paymentSignalAfter, pendingCheckout,
  type PaymentSignalRow,
} from "@/lib/checkout-pending";
import { isFirstPaymentDecline } from "@/lib/decline-help-mail";

const T0 = Date.parse("2026-11-19T10:00:00Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const redirect: PaymentSignalRow = { event: "checkout_redirected", created_at: at(0), tier: "flex_month" };
const hook = (whop_event: string, min: number): PaymentSignalRow => ({ event: "webhook_received", created_at: at(min), metadata: { whop_event } });

describe("isFirstPaymentDecline", () => {
  it("subscription_create, one_time and a free learner without a reason are first payments; renewals are not", () => {
    expect(isFirstPaymentDecline({ billingReason: "subscription_create", userTier: "pro" })).toBe(true);
    expect(isFirstPaymentDecline({ billingReason: "one_time", userTier: "free" })).toBe(true);
    expect(isFirstPaymentDecline({ billingReason: null, userTier: "free" })).toBe(true);
    expect(isFirstPaymentDecline({ billingReason: null, userTier: "pro" })).toBe(false);
    expect(isFirstPaymentDecline({ billingReason: "subscription_cycle", userTier: "free" })).toBe(false);
  });
});

describe("paymentSignalAfter: captured or pending capture", () => {
  it("a grant, a held grant, or a success, pending, created or action-required webhook after the redirect is a signal", () => {
    for (const row of [
      { event: "grant_succeeded", created_at: at(3) }, { event: "grant_failed", created_at: at(3) },
      hook("payment.succeeded", 3), hook("payment.pending", 3), hook("payment.created", 3), hook("payment.requires_action", 3),
    ] as PaymentSignalRow[]) expect(paymentSignalAfter([redirect, row], redirect.created_at)).toBe(true);
  });
  it("a payment.failed webhook is the decline itself, not a signal; rows before the redirect do not count", () => {
    expect(paymentSignalAfter([redirect, hook("payment.failed", 2)], redirect.created_at)).toBe(false);
    expect(paymentSignalAfter([redirect, hook("payment_failed", 2)], redirect.created_at)).toBe(false);
    expect(paymentSignalAfter([redirect, { event: "grant_succeeded", created_at: at(-5) }], redirect.created_at)).toBe(false);
  });
  it("a webhook row without a whop_event is unknown, so it counts as a signal", () => {
    expect(paymentSignalAfter([redirect, { event: "webhook_received", created_at: at(2), metadata: {} }], redirect.created_at)).toBe(true);
  });
});

describe("firstPurchaseReleaseDecision", () => {
  it("writes the release for a redirect of the failed tier with no signal and no release yet", () => {
    expect(firstPurchaseReleaseDecision([redirect, hook("payment.failed", 2)], "flex_month")).toBe("write");
  });
  it("no redirect of that tier: nothing to release", () => {
    expect(firstPurchaseReleaseDecision([redirect], "sitting_pass")).toBe("no_redirect");
    expect(firstPurchaseReleaseDecision([], "flex_month")).toBe("no_redirect");
  });
  it("a captured payment wins", () => {
    expect(firstPurchaseReleaseDecision([redirect, hook("payment.succeeded", 1)], "flex_month")).toBe("payment_signal");
    expect(firstPurchaseReleaseDecision([redirect, { event: "grant_succeeded", created_at: at(1), tier: "flex_month" }], "flex_month")).toBe("payment_signal");
  });
  it("a release already written after the redirect is not written twice (three declines, one row)", () => {
    const released: PaymentSignalRow = { event: "checkout_failed", created_at: at(2), tier: "flex_month", reason: "card_declined" };
    expect(firstPurchaseReleaseDecision([redirect, released, hook("payment.failed", 5)], "flex_month")).toBe("already_released");
  });
  it("a new redirect after an old release is judged on its own", () => {
    const released: PaymentSignalRow = { event: "checkout_failed", created_at: at(2), tier: "flex_month", reason: "card_declined" };
    const again: PaymentSignalRow = { ...redirect, created_at: at(20) };
    expect(firstPurchaseReleaseDecision([redirect, released, again, hook("payment.failed", 22)], "flex_month")).toBe("write");
  });
});

describe("abandonedReturnReleased (status route, on read)", () => {
  const events = [redirect];
  it("not before the settle window, even when the learner came back", () => {
    expect(abandonedReturnReleased(events, true, T0 + CHECKOUT_SETTLE_MS - 1)).toBe(false);
  });
  it("after the settle window with a return and no payment signal: released", () => {
    expect(abandonedReturnReleased(events, true, T0 + CHECKOUT_SETTLE_MS)).toBe(true);
    expect(pendingCheckout(events, T0 + CHECKOUT_SETTLE_MS, 48 * 3600_000)).not.toBeNull();
  });
  it("no return event: not released (the learner may still be paying)", () => {
    expect(abandonedReturnReleased(events, false, T0 + 3600_000)).toBe(false);
    expect(abandonedReturnReleased(events, null, T0 + 3600_000)).toBe(false);
  });
  it("a captured or pending payment after the redirect blocks the release", () => {
    expect(abandonedReturnReleased([redirect, hook("payment.pending", 3)], true, T0 + 3600_000)).toBe(false);
    expect(abandonedReturnReleased([redirect, { event: "grant_failed", created_at: at(3) }], true, T0 + 3600_000)).toBe(false);
  });
  it("judged on the latest redirect only", () => {
    const later: PaymentSignalRow = { ...redirect, created_at: at(30) };
    expect(abandonedReturnReleased([redirect, hook("payment.succeeded", 3), later], true, T0 + 60 * 60_000)).toBe(true);
    expect(abandonedReturnReleased([redirect, later], true, T0 + 35 * 60_000)).toBe(false);
  });
  it("no redirect: false", () => {
    expect(abandonedReturnReleased([], true, T0)).toBe(false);
  });
});
