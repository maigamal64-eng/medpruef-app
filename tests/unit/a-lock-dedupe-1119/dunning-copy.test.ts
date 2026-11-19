/** a-lock-dedupe-1119 rule 6: first-purchase failure copy; renewal copy unchanged byte for byte. */
import { describe, expect, it } from "vitest";
import { buildDunningMail, DUNNING_FIRST_PRICING_URL, isFirstPurchaseDunning } from "@/lib/dunning-mail";
import fixture from "./renewal-dunning-fixture.json";

const MANAGE = "https://whop.com/@me/settings/memberships/";

describe("renewal failure copy is unchanged byte for byte (fixture taken from cae11742)", () => {
  for (const isDe of [true, false]) for (const rec of [true, false]) {
    it(`${isDe ? "de" : "en"} ${rec ? "recovery link" : "billing link"}`, () => {
      const url = rec ? "https://whop.com/r/1?a=1&b=2" : MANAGE;
      const got = buildDunningMail({ isDe, firstName: "Anna <b>", declineCode: "insufficient_funds", recoveryUrl: rec ? url : null, actionUrl: url });
      expect(got).toEqual((fixture as Record<string, unknown>)[`${isDe ? "de" : "en"}_${rec ? "recovery" : "manage"}`]);
    });
  }
  it("no name, no code", () => {
    expect(buildDunningMail({ isDe: true, firstName: null, declineCode: null, recoveryUrl: null, actionUrl: MANAGE })).toEqual(fixture.de_nocode_noname);
  });
  it("an explicit firstPurchase false is the renewal copy", () => {
    expect(buildDunningMail({ isDe: true, firstName: null, declineCode: null, recoveryUrl: null, actionUrl: MANAGE, firstPurchase: false })).toEqual(fixture.de_nocode_noname);
  });
});

describe("isFirstPurchaseDunning: subscription_create and the learner not paid", () => {
  it("only that", () => {
    expect(isFirstPurchaseDunning({ billingReason: "subscription_create", userTier: "free" })).toBe(true);
    expect(isFirstPurchaseDunning({ billingReason: "subscription_create", userTier: null })).toBe(true);
    expect(isFirstPurchaseDunning({ billingReason: "SUBSCRIPTION_CREATE", userTier: "free" })).toBe(true);
    expect(isFirstPurchaseDunning({ billingReason: "subscription_create", userTier: "pro" })).toBe(false);
    expect(isFirstPurchaseDunning({ billingReason: "subscription_cycle", userTier: "free" })).toBe(false);
    expect(isFirstPurchaseDunning({ billingReason: null, userTier: "free" })).toBe(false);
  });
});

describe("first-purchase failure copy", () => {
  for (const isDe of [true, false]) {
    const base = { isDe, firstName: "Anna", declineCode: "insufficient_funds", recoveryUrl: null, actionUrl: MANAGE, firstPurchase: true };
    it(`${isDe ? "DE" : "EN"}: nothing charged, retry from /pricing with utm, no Whop link, no paid-term line`, () => {
      const { subject, html } = buildDunningMail(base);
      expect(html).toContain("utm_source=email");
      expect(html).toContain("utm_campaign=dunning_first");
      expect(html).toContain("https://medpruf.com/pricing?utm_source=email&amp;utm_campaign=dunning_first");
      expect(DUNNING_FIRST_PRICING_URL).toBe("https://medpruf.com/pricing?utm_source=email&utm_campaign=dunning_first");
      expect(html).not.toMatch(/whop/i);
      expect(html).not.toContain(MANAGE);
      expect(html).not.toMatch(isDe ? /bezahlten Laufzeit|Pro-Zugang läuft/ : /period you already paid|Pro access runs/);
      expect(html).toContain(isDe ? "nichts abgebucht" : "Nothing was charged");
      expect(`${subject}${html}`).not.toMatch(/[—–]|!/);
      expect(html).toContain("insufficient_funds");
      expect(html).toContain(isDe ? "[name]" : "[name]");
    });
    it(`${isDe ? "DE" : "EN"}: with a Whop recovery link the link is the recovery link only`, () => {
      const rec = "https://whop.com/r/abc";
      const { html } = buildDunningMail({ ...base, recoveryUrl: rec, actionUrl: rec });
      expect(html).toContain(rec);
      expect(html).not.toContain(MANAGE);
      expect(html).toContain("utm_campaign=dunning_first");
      expect(html).not.toMatch(isDe ? /bezahlten Laufzeit/ : /period you already paid/);
    });
  }
  it("escapes the name", () => {
    expect(buildDunningMail({ isDe: true, firstName: "<i>", declineCode: null, recoveryUrl: null, actionUrl: MANAGE, firstPurchase: true }).html).toContain("&lt;i&gt;");
  });
});
