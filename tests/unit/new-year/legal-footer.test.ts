import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Module-level JSX in imported components needs the classic global in this setup.
const React = await vi.hoisted(async () => {
  const mod = await import("react");
  (globalThis as Record<string, unknown>).React = mod;
  return mod;
});
vi.mock("next/navigation", () => ({ usePathname: () => "/faq" }));
vi.mock("next/link", () => ({ default: ({ children, ...p }: Record<string, unknown>) => React.createElement("a", p, children as never) }));

import { renderToString } from "react-dom/server";
import LegalFooter from "@/components/LegalFooter";

const render = (renderedYear: number) => renderToString(React.createElement(LegalFooter, { renderedYear }));

describe("legal footer year", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("the first render in January equals the HTML that was built in December", () => {
    vi.setSystemTime(new Date("2026-12-23T12:00:00Z"));
    const built = render(2026);
    vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
    expect(render(2026)).toBe(built);
    expect(built).toContain("2026");
  });

  it("the root layout passes the year it rendered with", () => {
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("<LegalFooter renderedYear={new Date().getFullYear()} />");
  });
});
