import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { middleware } from "@/middleware";
import { EXAM_SOURCE_IDS } from "@/lib/topics";
import { getExamLabel } from "@/lib/master-locale/exam-label";
import { buildAuthHref, freeStudyDestination } from "@/lib/auth-entry";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/landing",
  useSearchParams: () => new URLSearchParams(),
}));
(globalThis as { React?: typeof React }).React = React;
const { default: Landing } = await import("@/app/landing/LandingClient");

afterEach(() => vi.unstubAllEnvs());

describe("public practice entry", () => {
  it.each(EXAM_SOURCE_IDS)("retains the %s bank and attribution through the homepage redirect", examSource => {
    const destination = middleware(new NextRequest(`https://medpruf.com/?examSource=${examSource}&ref=TEST&utm_source=study&other=ignored`));
    const url = new URL(destination.headers.get("location")!);
    expect(url.pathname).toBe("/landing");
    expect(Object.fromEntries(url.searchParams)).toEqual({ ref: "TEST", examSource, utm_source: "study" });
  });

  it.each(["unknown", "constructor", ""])("ignores invalid bank %j without losing referral or campaign data", examSource => {
    const tags = { ref: "TEST", utm_source: "study", utm_medium: "post", utm_campaign: "exam", utm_content: "practice", rdt_cid: "demo" };
    const query = new URLSearchParams({ examSource, ...tags });
    const destination = middleware(new NextRequest(`https://medpruf.com/?${query}`));
    const url = new URL(destination.headers.get("location")!);
    expect(url.pathname).toBe("/landing");
    expect(Object.fromEntries(url.searchParams)).toEqual(tags);
  });

  it("leaves the returning-learner and Telegram routes alone", () => {
    const request = new NextRequest("https://medpruf.com/?examSource=pharma");
    request.cookies.set("mp_skip_landing", "1");
    expect(middleware(request).headers.get("location")).toBeNull();
    expect(middleware(new NextRequest("https://medpruf.com/?tg_start=example")).headers.get("location")).toBeNull();
  });

  for (const enabled of [true, false]) {
    it(`renders three free practice routes even before hydration, self-check enabled=${enabled}`, () => {
      vi.stubEnv("NEXT_PUBLIC_PUBLIC_SELFTEST", String(enabled));
      vi.stubEnv("NEXT_PUBLIC_PRICING_V2", String(enabled));
      const html = renderToStaticMarkup(createElement(Landing, { renderedAt: "2026-12-26T10:00:00Z" })).replaceAll("&amp;", "&");
      const practice = html.slice(html.indexOf('id="practice"'), html.indexOf('id="termine"'));
      expect(practice).toContain('data-testid="practice-start"');
      expect(practice.includes('data-testid="selftest-entry"')).toBe(enabled);
      if (enabled) expect(practice).toContain("/selbsttest?bank=kenntnispruefung&from=landing");
      expect(practice).toContain(enabled ? "/pricing#plan-flex-month" : "/pricing#first-month");
      for (const exam of EXAM_SOURCE_IDS) {
        expect(practice).toContain(getExamLabel(exam, "full", "de"));
        expect(html).toContain(buildAuthHref({ intent: "free", exam, next: freeStudyDestination(exam) }));
      }
    });
  }
});
