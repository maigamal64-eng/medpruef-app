/** The five surfaces: what each renders with a line and without one, the click and shown events, and the Settings order. */
import { readFileSync } from "node:fs";
import * as React from "react";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NearExamLine } from "@/lib/near-exam/contract";

const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tracker", () => ({ trackEvent: track }));
vi.mock("@/components/ui", () => ({ Dialog: (p: { title: string; children: ReactNode; footer: ReactNode }) => createElement("div", null, createElement("h2", null, p.title), p.children, p.footer) }));
vi.mock("@/components/trial-end/useTrialEnd", () => ({ useTrialEnd: () => null }));
vi.mock("@/components/trial-end/TrialEndCard", () => ({ default: () => null }));
// vitest compiles .tsx with the classic runtime in this repo: the components under test need React in scope.
(globalThis as { React?: typeof React }).React = React;
vi.stubEnv("NEXT_PUBLIC_PRICING_V2", "true");
const { default: PaywallUpgradeModal } = await import("@/components/PaywallUpgradeModal");
const { default: FreeWallCard } = await import("@/components/FreeWallCard");
const { nearExamClickLine, nearExamShown } = await import("@/lib/near-exam/contract");
const { homeWallText, wallCardText } = await import("@/lib/i18n-free-wall");
const { getGateCopy } = await import("@/lib/paywall-copy");
const { sanitizeEventData, isAllowedEvent } = await import("@/lib/analytics-events");

const near: NearExamLine = { state: "sitting", kind: "near_pass", days: "31-60", lines: ["L1", "L2", "L3"], cta: { label: "PLANS TO SITTING", href: "/pricing?gate=qbank_limit&bank=kmp_innsbruck&sitting=2027-02-03&sitting_end=2027-02-03" } };
const ask: NearExamLine = { state: "ask", kind: "ask", days: "none", lines: ["ASK"], cta: { label: "ADD", href: "/settings#exam-date" } };
const none: NearExamLine = { state: "none" };
const modal = (gate: "qbank_limit" | "mock_exam" | "bookmarks", nearLine?: NearExamLine) =>
  renderToStaticMarkup(createElement(PaywallUpgradeModal, { open: true, onOpenChange: () => {}, lang: "de", gate, nearLine }));
const links = (html: string) => [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

beforeEach(() => track.mockClear());

describe("the sheet", () => {
  const copy = getGateCopy({ lang: "de", gate: "qbank_limit" });
  it.each(["qbank_limit", "mock_exam"] as const)("%s: the lines replace the ask-on-the-pricing-page sentence, the renewal sentence stays, one plans button", (gate) => {
    const html = modal(gate, near);
    for (const l of near.lines) expect(html).toContain(l);
    expect(html).not.toContain(copy.fits!);
    expect(html).toContain(copy.renewal);
    expect(html).toContain("PLANS TO SITTING");
    expect(html).not.toContain(copy.primary);
    expect(links(html).filter((x) => x.startsWith("/pricing"))).toEqual([near.cta.href]);
  });
  it("no line: byte for byte today's sheet, also for the other gates", () => {
    expect(modal("qbank_limit", none)).toBe(modal("qbank_limit"));
    expect(modal("mock_exam", none)).toBe(modal("mock_exam"));
    expect(modal("bookmarks", near)).toBe(modal("bookmarks"));
    expect(modal("qbank_limit")).toContain(copy.fits!);
  });
  it("focus order: the sitting line adds no stop and moves none", () => {
    const stops = (html: string) => [...html.matchAll(/<(a|button)\b/g)].map((m) => m[1]);
    expect(stops(modal("qbank_limit", near))).toEqual(stops(modal("qbank_limit")));
  });
  it("ask: the line with its button, and the way to the plans stays", () => {
    const html = modal("qbank_limit", ask);
    expect(html).toContain("ASK");
    expect(links(html)).toContain("/settings#exam-date");
    expect(links(html)).toContain(copy.pricingHref);
    expect(html).toContain(copy.primary);
  });
});

describe("the cards", () => {
  const text = wallCardText({ lang: "de", gate: "qbank_limit", bankLabel: "Stichprobentest", limit: 150, seen: null });
  const home = homeWallText("de", "Stichprobentest");
  const card = (t: typeof text, line?: NearExamLine) => renderToStaticMarkup(createElement(FreeWallCard, { text: t, pricingHref: "/pricing?gate=qbank_limit", testId: "x", near: line, nearSurface: "wall_card" }));
  it.each([["wall", text], ["home", home]] as const)("%s card: lines and button from the sitting, without the general sentence", (_n, t) => {
    const fits = getGateCopy({ lang: "de", gate: "qbank_limit" }).fits!;
    expect(card(t)).toContain(fits);
    const html = card(t, near);
    expect(html).not.toContain(fits);
    for (const l of near.lines) expect(html).toContain(l);
    expect(links(html)).toEqual([near.cta.href]);
    expect(card(t, none)).toBe(card(t));
    expect(links(card(t, ask))).toEqual(["/settings#exam-date", "/pricing?gate=qbank_limit"]);
  });
});

describe("events", () => {
  it("the click adds only the line", () => {
    expect(nearExamClickLine(near)).toEqual({ line: "near_pass" });
    expect(nearExamClickLine(ask)).toEqual({ line: "ask" });
    expect(nearExamClickLine(none)).toEqual({});
    expect(nearExamClickLine(undefined)).toEqual({});
  });
  it("shown carries surface, bucket and kind; no date and no price survive the allowlist", () => {
    expect(nearExamShown(near, "quiz_sheet")).toEqual({ surface: "quiz_sheet", days: "31-60", kind: "near_pass" });
    expect(nearExamShown(none, "quiz_sheet")).toBeNull();
    expect(isAllowedEvent("near_exam_line_shown")).toBe(true);
    expect(sanitizeEventData("near_exam_line_shown", { surface: "home_card", days: "90+", kind: "fit", date: "2027-02-03", price: 59, total: "48 €" })).toEqual({ surface: "home_card", days: "90+", kind: "fit" });
    expect(sanitizeEventData("near_exam_line_shown", { surface: "2027-02-03", days: "38", kind: "59 €" })).toEqual({});
    expect(sanitizeEventData("paywall_click", { target: "pricing", gate: "qbank_limit", line: "near_pass" })).toEqual({ target: "pricing", gate: "qbank_limit", line: "near_pass" });
  });
});

describe("wiring", () => {
  const page = (p: string) => readFileSync(p, "utf8");
  it("the November line is gone from the mock wall", () => {
    expect(page("src/app/exam/page.tsx")).not.toMatch(/MockGate|mock-gate-sitting/);
    expect(page("src/components/PaywallUpgradeModal.tsx")).not.toMatch(/MockGate|mock-gate-sitting/);
  });
  it("Settings: the way to cancel and its steps come first; the line is the last thing inside the opened steps", () => {
    const s = page("src/app/settings/page.tsx");
    const link = s.indexOf("Abo bei Whop verwalten"), steps = s.indexOf("Schritte zur Kündigung bei Whop"), how = s.indexOf("wählen Sie Ihre Mitgliedschaft und dann"), line = s.indexOf("near-exam-cancel-line"), close = s.indexOf("</details>", steps);
    expect(link).toBeGreaterThan(0);
    expect(steps).toBeGreaterThan(link);
    expect(how).toBeGreaterThan(steps);
    expect(line).toBeGreaterThan(how);
    expect(close).toBeGreaterThan(line);
  });
});
