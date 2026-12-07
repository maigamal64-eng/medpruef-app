import { describe, expect, it } from "vitest";
import { displayChargedCents } from "@/lib/whop";
import { capturedChargeCents } from "@/lib/whop-amount-guard";

describe("displayChargedCents (kr-3)", () => {
  it("offer plans show their own price, new plans the catalogue price", () => {
    expect(displayChargedCents({ tier: "half_year", planId: "plan_YJ2Oat856QCC4" })).toBe(10000);
    expect(displayChargedCents({ tier: "guarantee_ticket", planId: "plan_znhiLWEaEp8mt" })).toBe(17900);
    expect(displayChargedCents({ tier: "half_year", planId: "plan_new" })).toBe(11900);
    expect(displayChargedCents({ tier: "guarantee_ticket", planId: null })).toBe(19900);
  });
  it("a captured EUR amount wins, a foreign currency does not", () => {
    expect(displayChargedCents({ tier: "half_year", planId: "plan_YJ2Oat856QCC4", capturedCents: 2700, currency: "EUR" })).toBe(2700);
    expect(displayChargedCents({ tier: "half_year", planId: "plan_YJ2Oat856QCC4", capturedCents: 11000, currency: "usd" })).toBe(10000);
  });
  it("capturedChargeCents skips amount_after_fees", () => {
    expect(capturedChargeCents({ final_amount: 27, amount_after_fees: 25 })).toBe(2700);
    expect(capturedChargeCents({ amount_after_fees: 25 })).toBeNull();
  });
});
