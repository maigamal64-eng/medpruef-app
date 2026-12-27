import { describe, expect, it } from "vitest";
import * as plan from "@/lib/study-plan-public";

describe("/lernplan: the language switch keeps the choice", () => {
  const now = new Date("2026-12-27T10:00:00Z");
  const cases = [
    ["SIP4a", { bank: "kenntnispruefung", sitting: "2027-02-19" }],
    ["SIP5a", { bank: "kenntnispruefung", sitting: "2027-02-15" }],
    ["Innsbruck", { bank: "kmp_innsbruck", sitting: "2027-02-03" }],
  ] as const;
  describe.each([["de", "en"], ["en", "de"]] as const)("%s to %s", (from, to) => {
    it.each(cases)("%s without weekly hours", (_name, choice) => {
      const url = new URL(plan.planLanguageHref({ ...choice, lang: from }, to, now), "https://medpruf.com");
      expect(url.pathname).toBe("/lernplan");
      expect(Object.fromEntries(url.searchParams)).toEqual({ ...choice, lang: to });
      expect(plan.parsePublicPlanQuery(Object.fromEntries(url.searchParams), now).form).toMatchObject(choice);
    });
    it("with hours, and with the bank named by a post link", () => {
      const q = (p: Record<string, string>) => Object.fromEntries(new URL(plan.planLanguageHref(p, to, now), "https://medpruf.com").searchParams);
      expect(q({ bank: "kenntnispruefung", sitting: "2027-02-19", hours: "8", lang: from })).toEqual({ bank: "kenntnispruefung", sitting: "2027-02-19", hours: "8", lang: to });
      expect(q({ exam: "sip4a", sitting: "2027-02-19" })).toEqual({ exam: "kenntnispruefung", sitting: "2027-02-19", lang: to });
      expect(q({ hours: "8" })).toEqual({ hours: "8", lang: to });
    });
  });
  it("drops what the page does not know", () => {
    expect(plan.planLanguageHref({ bank: "evil", sitting: "1999-01-01", hours: "999", x: "1" }, "en", now)).toBe("/lernplan?lang=en");
  });
});
