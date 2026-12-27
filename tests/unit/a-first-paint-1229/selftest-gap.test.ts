import { describe, expect, it } from "vitest";

describe("self-test result on a phone", () => {
  it("the button beside the score keeps its distance from the line below", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/selbsttest/_parts/SelftestResult.tsx", "utf8")).toMatch(/className="[^"]*\bmb-3 sm:mb-0\b[^"]*" data-testid="selftest-save-jump"/);
  });
});
