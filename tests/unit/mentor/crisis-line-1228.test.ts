/** a-mentor-cut-1228: the crisis line under a locked mentor field and the call links in the crisis reply. */
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/lib/tracker", () => ({ trackEvent: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), usePathname: () => "/mentor", useSearchParams: () => new URLSearchParams() }));

import CrisisLine, { CRISIS_LINE_NUMBERS, isCrisisReply } from "@/components/mentor/CrisisLine";
import { AssistantBubble } from "@/components/mentor/ChatMessage";
import { CRISIS_REPLY } from "@/lib/mentor/crisis-reply";

beforeAll(() => vi.stubGlobal("React", React));
const LANGS = Object.keys(CRISIS_REPLY) as Array<keyof typeof CRISIS_REPLY>;
const hrefs = (html: string) => [...html.matchAll(/href="(tel:[^"]+)"/g)].map((m) => m[1]);
const bubble = (text: string, over: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(AssistantBubble, {
  lang: "de", packagesHref: "/mentor/packages", waitSeconds: 0, onRetry: () => {}, onNewChat: () => {}, onRephrase: () => {}, onChooseUniversity: () => {},
  msg: { id: "a", role: "assistant", status: "done", text, final: { type: "final", result: "answer", request_id: "r", conversation_id: "c", charged: false, credits_used: 0, credits_left: 0, answer_blocks: [{ text, fact_ids: [] }], citations: [], retries: 0 }, ...over },
} as never));

describe("crisis line under the locked field", () => {
  it.each(LANGS)("%s: both numbers as call links of 44 px, the numbers of the checked reply, no dash", (lang) => {
    const html = renderToStaticMarkup(createElement(CrisisLine, { lang }));
    expect(hrefs(html)).toEqual(["tel:142", "tel:116123"]);
    expect(html.match(/min-h-11 min-w-11/g)).toHaveLength(2);
    expect(html).toContain(`lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"`);
    expect(html).toContain("Telefonseelsorge");
    for (const { number } of CRISIS_LINE_NUMBERS) expect(CRISIS_REPLY[lang]).toContain(number);
    expect(html).not.toMatch(/[–—]|\bKI\b|\bAI\b|\bBot\b/);
  });
  it("names the two countries", () => {
    const text = (l: "de" | "ar") => renderToStaticMarkup(createElement(CrisisLine, { lang: l })).replace(/<[^>]+>/g, " ");
    expect(text("de")).toMatch(/142\s+Österreich\s+116123\s+Deutschland/);
    expect(text("ar")).toMatch(/142\s+النمسا\s+116123\s+ألمانيا/);
  });
  it("stands under every locked state of the screen: the field, the credits panel and the resting page", () => {
    const src = readFileSync("src/components/mentor/MentorChatScreen.tsx", "utf8");
    expect(src).toMatch(/usage\.status === "disabled" && !sheet \? \([\s\S]{0,900}<CrisisLine/);
    expect(src).toMatch(/\{crisisLine && <CrisisLine/);
  });
});

describe("the crisis reply in the chat", () => {
  it.each(LANGS)("%s: every number is a call link, no billing word", (lang) => {
    const html = bubble(CRISIS_REPLY[lang]);
    expect([...new Set(hrefs(html))].sort()).toEqual(["tel:08001110111", "tel:112", "tel:116123", "tel:142", "tel:144"]);
    expect(html).not.toMatch(/Nicht berechnet|data-mentor-cost-line/);
    expect(html.replace(/<[^>]+>/g, "")).toContain(CRISIS_REPLY[lang].split("\n\n")[1].replace(/'/g, "&#x27;"));
  });
  it("restored without its result and hidden while writing: still shown in full with links", () => {
    expect(hrefs(bubble(CRISIS_REPLY.de, { final: undefined }))).toContain("tel:142");
    expect(hrefs(bubble(CRISIS_REPLY.de, { hidden: true }))).toContain("tel:142");
  });
  it("the jump button never comes up for it: it lay on 112 or 144 on small phones", () => {
    const calls = readFileSync("src/components/mentor/MentorChatScreen.tsx", "utf8").match(/setJumpAnswer\([^\n]*/g)!.filter((c) => !c.startsWith("setJumpAnswer(null)"));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('!answer.querySelector("[data-crisis-reply]")');
    expect(bubble(CRISIS_REPLY.tr)).toContain("data-crisis-reply");
  });
  it("an ordinary free answer keeps its line and gets no links", () => {
    const html = bubble("Der Notruf ist 144 oder 112.");
    expect(html).toContain("Nicht berechnet");
    expect(hrefs(html)).toEqual([]);
    expect(isCrisisReply("Kapitel 142, 144 und 112")).toBe(false);
  });
});
