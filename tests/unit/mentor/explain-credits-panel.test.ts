// a-explain-button-u2u4-1214, U3 (SPEC R18, acceptance 4 panel half): the free credits panel has no price,
// no euro sign, a working /pricing link and a way back to the same card. The sheet frame is a dialog.
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });
vi.mock("next/dynamic", () => ({ default: () => () => null }));
let confirm: { credits: number; questions: number } | null = null;
vi.mock("@/lib/hooks/useUserTier", () => ({ useUserTier: () => ({ firstRunConfirm: confirm, referralSurface: false }) }));
vi.mock("@/lib/hooks/useReferralInvite", () => ({ useReferralInvite: () => null }));
vi.mock("@/components/referrals/ReferralShareActions", () => ({ default: () => null }));
vi.mock("@/components/email-confirm/EmailConfirmLine", () => ({ default: (p: { lineText?: string }) => React.createElement("p", { "data-confirm": "1" }, p.lineText) }));
vi.mock("@/lib/tracker", () => ({ trackEvent: vi.fn() }));

import ExplainCreditsPanel from "@/components/mentor/ExplainCreditsPanel";
import { ExplainSheet } from "@/components/mentor/ExplainSheet";
import { entryT, type EntryCopyKey } from "@/components/mentor/entries/entry-copy";

beforeAll(() => vi.stubGlobal("React", React));

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const panel = (p: Record<string, unknown>) => renderToStaticMarkup(createElement(ExplainCreditsPanel, { lang: "de", kind: "none", moment: "before_answer", learnerId: "u1", onBack: () => {}, ...p } as never));

describe("credits panel copy (spec section 7, verbatim)", () => {
  const KEYS: EntryCopyKey[] = ["panel_title", "free_used", "pro_includes", "see_plans", "free_before", "free_after"];
  it("every key has DE and EN, no dash, no exclamation mark, and the spec text", () => {
    for (const key of KEYS) for (const lang of ["de", "en"]) {
      const s = entryT(key, lang);
      expect(s.length).toBeGreaterThan(0);
      expect(s).not.toMatch(/[–—!]/);
    }
    expect(entryT("panel_title", "de")).toBe("Für Erklärungen vom Mentor brauchen Sie Credits.");
    expect(entryT("panel_title", "en")).toBe("Explanations from the mentor use credits.");
    expect(entryT("free_used", "de")).toBe("Ihre Gratis-Credits sind verbraucht.");
    expect(entryT("pro_includes", "de")).toBe("In Pro sind Credits für den Mentor enthalten.");
    expect(entryT("pro_includes", "en")).toBe("Pro includes credits for the mentor.");
    expect(entryT("see_plans", "de")).toBe("Tarife ansehen");
    expect(entryT("free_before", "de")).toBe("Kostenlos weiter: Wählen Sie eine Antwort. Danach sehen Sie die Lösung und, wo vorhanden, die Erklärung.");
    expect(entryT("free_before", "en")).toBe("Free: choose an answer, and you will see the solution and, where available, the explanation.");
    expect(entryT("free_after", "de")).toBe("Kostenlos: Unter Ihrer Antwort sehen Sie die Lösung und, wo vorhanden, die Erklärung.");
    expect(entryT("free_after", "en")).toBe("Free: below your answer you see the solution and, where available, the explanation.");
  });
  it("pro_includes names no number and no price (SoT line 82 HOLD)", () => {
    for (const lang of ["de", "en"]) expect(entryT("pro_includes", lang)).not.toMatch(/\d|€|EUR|Euro/i);
  });
});

describe("ExplainCreditsPanel (R18)", () => {
  it("state none: title, confirm line when the offer is on, Pro line, plans link, free path line, back button, in that order", () => {
    confirm = { credits: 25, questions: 20 };
    const html = panel({ kind: "none" });
    const t = text(html);
    const order = ["Für Erklärungen vom Mentor brauchen Sie Credits.", "Gratis-Credits", "In Pro sind Credits für den Mentor enthalten.", "Tarife ansehen", "Kostenlos weiter: Wählen Sie eine Antwort.", "Zur Frage zurück"].map((s) => t.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('href="/pricing"');
    expect(html).toContain("data-confirm");
    confirm = null;
  });
  it("no euro sign, no package name, no digit outside the configured confirm line", () => {
    confirm = null;
    for (const kind of ["none", "free_used", "disabled"] as const) for (const moment of ["before_answer", "after_answer"] as const) for (const lang of ["de", "en"]) {
      const t = text(panel({ kind, moment, lang }));
      expect(t).not.toMatch(/€|EUR\b|Euro|Mentor Plus|Basis|Top-?up/i);
      expect(t).not.toMatch(/\d/);
    }
  });
  it("the confirm line shows only for none and disabled while the offer is on; free_used shows its own line instead", () => {
    confirm = { credits: 25, questions: 20 };
    expect(panel({ kind: "none" })).toContain("data-confirm");
    expect(panel({ kind: "disabled" })).toContain("data-confirm");
    const used = panel({ kind: "free_used" });
    expect(used).not.toContain("data-confirm");
    expect(text(used)).toContain("Ihre Gratis-Credits sind verbraucht.");
    confirm = null;
    expect(panel({ kind: "none" })).not.toContain("data-confirm");
  });
  it("the free path line follows the moment", () => {
    expect(text(panel({ moment: "before_answer" }))).toContain("Kostenlos weiter: Wählen Sie eine Antwort.");
    expect(text(panel({ moment: "after_answer" }))).toContain("Kostenlos: Unter Ihrer Antwort sehen Sie die Lösung und, wo vorhanden, die Erklärung.");
    expect(text(panel({ moment: "after_answer", lang: "en" }))).toContain("Free: below your answer you see the solution and, where available, the explanation.");
  });
  it("a primary back button, at least 44 px, that is a real button", () => {
    const html = panel({});
    expect(html).toMatch(/<button[^>]*data-explain-panel-back[^>]*class="[^"]*mp-btn--primary[^"]*min-h-11/);
  });
});

describe("ExplainSheet frame (R13)", () => {
  it("renders a modal dialog with the back label and a 480 px right panel from lg", () => {
    const html = renderToStaticMarkup(createElement(ExplainSheet, { questionId: 42, moment: "before_answer", lang: "de", draft: "x", onClose: () => {}, onFallback: () => {} } as never));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("data-explain-sheet");
    expect(html).toMatch(/lg:w-\[480px\]/);
  });
  it("source: lazy chat with ssr false, Escape and popstate close, visualViewport height, focus restore", () => {
    const src = readFileSync("src/components/mentor/ExplainSheet.tsx", "utf8");
    expect(src).toMatch(/dynamic\([\s\S]*ssr:\s*false/);
    expect(src).toContain("Escape");
    expect(src).toContain("popstate");
    expect(src).toContain("visualViewport");
    expect(src).toContain(".focus(");
  });
});

describe("MentorChatScreen: the sheet prop is the only change to the chat screen's behaviour", () => {
  const src = readFileSync("src/components/mentor/MentorChatScreen.tsx", "utf8");
  it("takes an optional sheet prop and skips MentorFrame only with it", () => {
    expect(src).toMatch(/sheet\?: ExplainSheetProps/);
    expect(src).toMatch(/sheet \? content : <MentorFrame session=\{session\}>\{content\}<\/MentorFrame>/);
  });
});
