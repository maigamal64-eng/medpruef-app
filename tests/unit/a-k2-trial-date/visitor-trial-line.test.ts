import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { moneyCopyLang, visitorTrialLineFor } from "@/lib/billing-copy-i18n";
import { billingAmount } from "@/lib/billing-copy";

const data = { trialDays: 3, priceAfterCents: 2400, chargeAt: "2026-12-13T10:00:00.000Z" };

describe("visitorTrialLineFor", () => {
  it("DE with date states the first charge if the visitor starts today", () => {
    const line = visitorTrialLineFor(moneyCopyLang("de"), data);
    expect(line).toContain("Wenn Sie heute starten");
    expect(line).toContain("13. Dezember 2026");
    expect(line).toContain(billingAmount(2400, "de"));
    expect(line).not.toMatch(/[—–]/);
  });
  it("EN with date", () => {
    const line = visitorTrialLineFor(moneyCopyLang("en"), data);
    expect(line).toContain("If you start today");
    expect(line).toContain("December 13, 2026");
    expect(line).toContain(billingAmount(2400, "en"));
    expect(line).not.toMatch(/[—–]/);
  });
  it("missing or invalid date falls back to the undated sentence", () => {
    for (const chargeAt of [undefined, null, "nope"]) {
      const de = visitorTrialLineFor(moneyCopyLang("de"), { ...data, chargeAt });
      const en = visitorTrialLineFor(moneyCopyLang("en"), { ...data, chargeAt });
      expect(de).toBe(`3 Tage Pro mit vollem Zugang. Karte nötig, heute ${billingAmount(0, "de")}. Danach ${billingAmount(2400, "de")} alle 30 Tage, wenn Sie nicht vorher kündigen.`);
      expect(en).toBe(`3 days of Pro with full access. Card required, ${billingAmount(0, "en")} today. Then ${billingAmount(2400, "en")} every 30 days unless you cancel before.`);
    }
  });
  it("other languages render the English block", () => {
    expect(visitorTrialLineFor(moneyCopyLang("ru"), data)).toContain("If you start today");
  });
  it("the visitor tile renders through the builder with the API charge_at", () => {
    const src = readFileSync("src/app/pricing/PricingClient.tsx", "utf8");
    expect(src).toMatch(/visitorTrialLineFor\(moneyCopyLang\(lang\), \{[^}]*chargeAt: terms\.charge_at/);
  });
});
