import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Found 27 Dec 2026: the confirm sheet opened without an exam date; closing it gave the focus back to the plan button and a phone jumped away from the request.
const src = readFileSync("src/app/pricing/PricingClient.tsx", "utf8");
const body = (name: string) => src.slice(src.indexOf(`const ${name} = useCallback`), src.indexOf("}, [", src.indexOf(`const ${name} = useCallback`)));

describe("the exam date is asked before the confirm sheet", () => {
  it("chooseTier asks first and only then opens the sheet", () => {
    const b = body("chooseTier");
    expect(b.indexOf("askForSitting(tier)")).toBeGreaterThan(0);
    expect(b.indexOf("askForSitting(tier)")).toBeLessThan(b.indexOf("setConfirmTier(tier)"));
  });
  it("checkout keeps its own check, for a signed-out click and the way back from sign-in", () => {
    const b = body("createCheckout");
    expect(b.indexOf("askForSitting(tier)")).toBeGreaterThan(0);
    expect(b.indexOf("askForSitting(tier)")).toBeLessThan(b.indexOf("/api/whop/checkout"));
  });
  it("the request leaves the screen once a date is chosen, also when the saved date arrives late", () => {
    expect(src).toContain('{sittingNeeded > 0 && timing?.kind !== "sitting" && (');
  });
  it("the request stands above the dates, is scrolled to and gets the focus, on every tap", () => {
    expect(src.indexOf("data-sitting-needed")).toBeGreaterThan(src.indexOf('id="exam-timing"'));
    expect(src.indexOf("data-sitting-needed")).toBeLessThan(src.indexOf("<ExamTimingPicker"));
    expect(body("askForSitting")).toContain("setSittingNeeded((n) => n + 1)");
    const effect = src.slice(src.indexOf("if (!sittingNeeded) return;"), src.indexOf("}, [sittingNeeded]);"));
    expect(effect).toContain('getElementById("exam-timing")?.scrollIntoView({ block: "start" })');
    expect(effect).toContain("sittingRequest.current?.focus({ preventScroll: true })");
  });
  it("only the pass and the 6 months need a date", () => {
    expect(body("askForSitting")).toContain('(tier !== "sitting_pass" && tier !== "half_year") || sittingFor(tier)) return false;');
  });
});
