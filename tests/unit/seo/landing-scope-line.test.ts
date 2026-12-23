import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";

vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });

import { renderToStaticMarkup } from "react-dom/server";
import LandingLayout from "@/app/landing/layout";

afterEach(() => vi.unstubAllEnvs());

describe("the scope line on the landing page", () => {
  it("comes after the page: above it, the fixed transparent header runs through the text", () => {
    vi.stubEnv("SEO_GSC_COPY_ENABLED", "true");
    const html = renderToStaticMarkup(createElement(LandingLayout, null, createElement("main", null, "PAGE")));
    expect(html).toContain("data-seo-scope");
    expect(html.indexOf("data-seo-scope")).toBeGreaterThan(html.indexOf("PAGE"));
  });
});
