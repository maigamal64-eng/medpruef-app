/**
 * a-lock-rebase-1208 (dunning a): which declines get no dunning mail. The webhook and cron paths are covered in
 * tests/unit/a-trial-decline-mail/decline-help.test.ts and tests/unit/a-lock-dedupe-1119/dunning-dedupe.test.ts.
 */
import { describe, expect, it } from "vitest";
import { isUnpaidFirstPurchaseDecline } from "@/lib/dunning-mail";

describe("isUnpaidFirstPurchaseDecline", () => {
  it("a free learner's declined first subscription charge or one-time purchase: no mail", () => {
    expect(isUnpaidFirstPurchaseDecline({ billingReason: "subscription_create", userTier: "free" })).toBe(true);
    expect(isUnpaidFirstPurchaseDecline({ billingReason: "SUBSCRIPTION_CREATE", userTier: null })).toBe(true);
    expect(isUnpaidFirstPurchaseDecline({ billingReason: "one_time", userTier: "free" })).toBe(true);
  });
  it("a renewal keeps its mail, also for a learner whose tier already lapsed", () => {
    expect(isUnpaidFirstPurchaseDecline({ billingReason: "subscription_cycle", userTier: "free" })).toBe(false);
    expect(isUnpaidFirstPurchaseDecline({ billingReason: "subscription_cycle", userTier: "pro" })).toBe(false);
  });
  it("no billing reason keeps its mail (cannot tell a renewal apart)", () => {
    expect(isUnpaidFirstPurchaseDecline({ billingReason: null, userTier: "free" })).toBe(false);
    expect(isUnpaidFirstPurchaseDecline({ billingReason: "", userTier: "free" })).toBe(false);
  });
  it("a paying learner's first charge of a new plan keeps its mail", () => {
    expect(isUnpaidFirstPurchaseDecline({ billingReason: "subscription_create", userTier: "pro" })).toBe(false);
    expect(isUnpaidFirstPurchaseDecline({ billingReason: "one_time", userTier: "pro" })).toBe(false);
  });
});
