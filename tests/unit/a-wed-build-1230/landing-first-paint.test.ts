import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// a-wed-build2-1230: on a slow line the headline is readable from the HTML, before any script.
// `.lp-reveal` is opacity 0 until the observer runs, so nothing around the h1 may carry it.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/landing",
  useSearchParams: () => new URLSearchParams(),
}));
(globalThis as { React?: typeof React }).React = React;
const { default: Landing } = await import("@/app/landing/LandingClient");

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
/** Opening tags of the elements around the first h1, the h1 included. */
function aroundHeadline(html: string): string[] {
  const open: string[] = [];
  for (const [tag, close, name] of html.replace(/<(style|script)[\s\S]*?<\/\1>/g, "").matchAll(/<(\/?)([a-z][a-z0-9]*)[^>]*>/gi)) {
    if (close) open.pop();
    else if (name === "h1") return [...open, tag];
    else if (!VOID.test(name) && !tag.endsWith("/>")) open.push(tag);
  }
  throw new Error("no h1 in the page");
}

describe("start page before the scripts", () => {
  it("the headline is in the HTML and nothing around it waits for the reveal", () => {
    const html = renderToStaticMarkup(createElement(Landing, { renderedAt: "2026-12-30T09:00:00Z" }));
    const around = aroundHeadline(html);
    expect(around[0]).toContain("lp-root");
    expect(around.filter((tag) => /\blp-reveal\b/.test(tag))).toEqual([]);
  });
});
