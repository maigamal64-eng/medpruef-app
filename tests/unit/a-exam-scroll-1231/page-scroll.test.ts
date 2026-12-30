import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const React = await vi.hoisted(async () => {
  const mod = await import("react");
  (globalThis as Record<string, unknown>).React = mod;
  return mod;
});
vi.mock("next/navigation", () => ({ usePathname: () => "/exam" }));
vi.mock("next/link", () => ({ default: ({ children, ...p }: Record<string, unknown>) => React.createElement("a", p, children as never) }));

import { renderToString } from "react-dom/server";
import LegalFooter from "@/components/LegalFooter";

// The heights themselves are measured in tests/e2e/responsive/exam-run-page-scroll.spec.ts.
const page = readFileSync("src/app/exam/page.tsx", "utf8");
const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("the page behind an open exam run", () => {
  it("the overview holds its own hidden labels", () => {
    const aside = page.match(/<aside className="([^"]*)"/g) ?? [];
    expect(aside).toHaveLength(1);
    expect(aside[0]).toMatch(/\brelative\b/);
    expect(aside[0]).toMatch(/\boverflow-y-auto\b/);
  });

  it("only the running exam is marked, never the entry, the results or the review", () => {
    expect(page.match(/data-exam-run/g)).toHaveLength(1);
    const run = page.slice(page.indexOf("data-exam-run"));
    expect(run).toContain("<ExamClock");
    expect(run).not.toContain('phase === "results"');
    expect(run).not.toContain("<AppLayout");
  });

  it("the footer steps out of the page while a run is marked, and only then", () => {
    expect(renderToString(React.createElement(LegalFooter, { renderedYear: 2026 }))).toContain("data-legal-footer");
    const rules = css.split("}").filter((r) => r.includes("data-legal-footer"));
    expect(rules).toHaveLength(1);
    expect(rules[0].replace(/\s+/g, " ").trim()).toBe("body:has([data-exam-run]) [data-legal-footer] { display: none;");
  });

  it("an open cookie choice keeps its room without a page scroll", () => {
    expect(css).toMatch(/\.mp-consent-pending \.mp-focus-layout:has\(\[data-exam-run\]\) \{ max-height: calc\(100dvh - var\(--mp-cookie-h, 96px\)\); \}/);
  });
});
