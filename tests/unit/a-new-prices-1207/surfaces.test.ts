import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// a-new-prices-1207: every learner-facing price surface renders 119 and 199
// (DE and EN) from the one price source; the old amounts appear nowhere.
beforeEach(() => vi.stubEnv("NEXT_PUBLIC_PRICING_V2", "true"));
afterEach(() => vi.unstubAllEnvs());

import { planFacts } from "@/app/pricing/_parts/plans";
import { planPrice, planPriceAgent } from "@/lib/pricing-v2/price-facts";
import { v2JsonLdOffers } from "@/lib/pricing-v2/structured";
import { v2LandingPreview } from "@/lib/pricing-v2/landing-preview";
import { v2Readiness } from "@/lib/pricing-v2/readiness";
import { renderLlmsFullTxt, renderLlmsTxt, v2PaidSentence } from "@/lib/agent-docs/render-llms";
import { billingPlansSummary } from "@/lib/billing-copy";

const READY: Record<string, string> = { HALF_YEAR_AUTO_STOP_ENABLED: "true", HALF_YEAR_AUTO_STOP_DRY_RUN: "false", HALF_YEAR_REMINDER_EMAILS_ENABLED: "true", TICKET_RENEWAL_ENABLED: "true", TICKET_REMINDER_EMAILS_ENABLED: "true", AI_FEATURES_ENABLED: "true", MENTOR_ENABLED: "true", MENTOR_ACCESS_SCOPE: "signed_in", MENTOR_INCLUDED_RAISE_ENABLED: "true", MENTOR_HOUSE_GRANTS_SCOPE: "signed_in" };
const OLD = /(€ ?(100|179)\b|\b(100|179) ?€|EUR ?(100|179)\b)/;

describe("price surfaces", () => {
  it("cards and price helpers: 119 and 199, DE and EN", () => {
    expect(planFacts("half_year", "de").amount).toBe("119 €");
    expect(planFacts("guarantee_ticket", "de").amount).toBe("199 €");
    expect(planPrice("half_year", "de")).toContain("119");
    expect(planPrice("guarantee_ticket", "en")).toContain("199");
    expect(planFacts("half_year", "en").amount).toContain("119");
    expect(planFacts("guarantee_ticket", "en").amount).toContain("199");
    expect(planPriceAgent("half_year")).toBe("€119");
    expect(planPriceAgent("guarantee_ticket")).toBe("€199");
  });
  it("JSON-LD offers carry the new prices", () => {
    const offers = v2JsonLdOffers(READY);
    const price = (name: string) => offers.find((o) => o.name === name)?.price;
    expect(price("6 months")).toBe("119");
    expect(price("Guarantee Ticket")).toBe("199");
  });
  it("landing, llms, agent sentence and billing summary carry no old amount", () => {
    const texts = [
      JSON.stringify(v2LandingPreview(v2Readiness(READY))), v2PaidSentence(READY), renderLlmsTxt(READY, true), renderLlmsFullTxt(true, READY),
      billingPlansSummary("de"), billingPlansSummary("en"), JSON.stringify(v2JsonLdOffers(READY)),
    ];
    for (const t of texts) expect(t).not.toMatch(OLD);
    expect(texts[1]).toContain("€199");
    expect(texts[1]).toContain("€119");
    expect(texts[0]).toContain("199 €");
  });
});
