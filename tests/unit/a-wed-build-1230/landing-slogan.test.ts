import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// a-wed-build2-1230, variant C: the new start page keeps the slogan as a strong line; the h1 stays the h1.
const state = vi.hoisted(() => ({ lang: "de" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/landing",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<typeof import("@/lib/i18n")>()), useLang: () => state.lang }));
(globalThis as { React?: typeof React }).React = React;
const { default: Landing } = await import("@/app/landing/LandingClient");

const TEXT = {
  de: { first: "Sie waren nie unqualifiziert.", second: "Nur ungeprüft.", h1: "Übungsfragen zur Nostrifizierung" },
  en: { first: "You were never unqualified.", second: "Only unproven.", h1: "Practise for your medical exams" },
} as const;

describe("slogan on the first screen", () => {
  beforeEach(() => { state.lang = "de"; });
  it.each(["de", "en"] as const)("%s: once on the page, second sentence set apart, before the bank choice", (lang) => {
    state.lang = lang;
    const html = renderToStaticMarkup(createElement(Landing, { renderedAt: "2026-12-30T09:00:00Z" }));
    const t = TEXT[lang];
    const slogan = /<p[^>]*\blp-slogan\b[^>]*>([\s\S]*?)<\/p>/.exec(html);
    expect(slogan?.[0]).toContain("font-display");
    expect(slogan?.[1]).toBe(`${t.first} <em>${t.second}</em>`);
    expect(html.split(t.first)).toHaveLength(2);
    expect([...html.matchAll(/<h1[^>]*>([^<]*)<\/h1>/g)].map((m) => m[1])).toEqual([t.h1]);
    expect(html.indexOf("lp-slogan")).toBeLessThan(html.indexOf('data-testid="landing-practice"'));
  });
});
