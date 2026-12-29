import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { formatDisplayDate } from "@/lib/exam-formats";
import { OFFICIAL_SITTINGS } from "@/lib/exam-dates";
import { calendarRows } from "@/lib/exam-calendar";
import { HELD_SITTINGS } from "../helpers/unconfirmed-window";
import { nextSipWindow } from "@/lib/exam-calendar/sip-window";

(globalThis as { React?: typeof React }).React = React;
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, redirect: (to: string) => { throw new Error(`NEXT_REDIRECT:${to}`); },
  usePathname: () => "/", useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => new URLSearchParams(),
}));

const at = (iso: string) => vi.useFakeTimers({ now: new Date(iso), toFake: ["Date"] });
// Loaded once up front: the first import of a page compiles for seconds on a busy machine.
beforeAll(async () => {
  await Promise.all([import("@/app/pruefungskalender/page"), import("@/app/pruefungskalender/[slug]/page"), import("@/app/exam-formats/[exam]/page")]);
}, 60_000);
beforeEach(() => { vi.stubEnv("SITTING_PAGES_ENABLED", "true"); });
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

type Lang = "de" | "en";
const PAGES: Record<string, (lang: Lang) => Promise<string>> = {
  calendar: async (lang) => renderToStaticMarkup(await (await import("@/app/pruefungskalender/page")).default({ searchParams: Promise.resolve({ lang }) })),
  "format sip4a": async (lang) => renderToStaticMarkup(await (await import("@/app/exam-formats/[exam]/page")).default({ params: Promise.resolve({ exam: "sip4a" }), searchParams: Promise.resolve({ lang }) })),
  "format sip5a": async (lang) => renderToStaticMarkup(await (await import("@/app/exam-formats/[exam]/page")).default({ params: Promise.resolve({ exam: "sip5a" }), searchParams: Promise.resolve({ lang }) })),
  "sitting sip4a": async (lang) => renderToStaticMarkup(await (await import("@/app/pruefungskalender/[slug]/page")).default({ params: Promise.resolve({ slug: "sip4a-2027-02-19" }), searchParams: Promise.resolve({ lang }) })),
  "sitting sip5a": async (lang) => renderToStaticMarkup(await (await import("@/app/pruefungskalender/[slug]/page")).default({ params: Promise.resolve({ slug: "sip5a-2027-02-15" }), searchParams: Promise.resolve({ lang }) })),
};
const block = (html: string) => /<section[^>]*data-sip-start[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";

describe("registration window and free start on top of the calendar and SIP pages", () => {
  const feb = OFFICIAL_SITTINGS.find((s) => s.exam_key === "sip4a" && s.date === "2027-02-19")!;

  it.each(Object.keys(PAGES).flatMap((p) => (["de", "en"] as const).map((l) => [p, l] as const)))("%s, %s", async (name, lang) => {
    at("2026-12-30T10:00:00Z");
    const html = await PAGES[name](lang);
    const b = block(html);
    expect(b).toContain(formatDisplayDate(feb.registration_opens!, lang));
    expect(b).toContain(formatDisplayDate(feb.registration_closes!, lang));
    expect(b).toContain(`href="${feb.source_url}"`);
    const href = /href="(\/login\?[^"]*)"/.exec(b)?.[1].replaceAll("&amp;", "&") ?? "";
    const q = new URL(href, "https://medpruf.com").searchParams;
    expect(q.get("mode")).toBe("register");
    expect(q.get("intent")).toBe("free");
    expect(q.get("exam")).toBe("kenntnispruefung");
    expect(q.get("next")).toBe("/quiz?examSource=kenntnispruefung&practiceMode=unseen");
    expect(b).not.toMatch(/€|EUR|[–—]/);
    // On top: right after the page title, before any rule, card or notice.
    for (const later of ["<aside", "data-rule=", "data-sitting=", "data-window-row"]) {
      const i = html.indexOf(later);
      if (i > -1) expect(html.indexOf("data-sip-start"), later).toBeLessThan(i);
    }
    expect(html.indexOf("data-sip-start")).toBeGreaterThan(html.indexOf("</h1>"));
  });

  it("the other sitting and format pages stay as they were", async () => {
    at("2026-12-30T10:00:00Z");
    const stp = renderToStaticMarkup(await (await import("@/app/pruefungskalender/[slug]/page")).default({ params: Promise.resolve({ slug: "stichprobentest-innsbruck-2027-02-03" }), searchParams: Promise.resolve({}) }));
    const rez = renderToStaticMarkup(await (await import("@/app/exam-formats/[exam]/page")).default({ params: Promise.resolve({ exam: "rezeptierkunde" }), searchParams: Promise.resolve({}) }));
    for (const html of [stp, rez]) expect(html).not.toContain("data-sip-start");
  });

  it("moves on by itself after the close and skips a window nobody confirmed", () => {
    expect(nextSipWindow({ now: new Date("2026-12-30T10:00:00Z") })?.sittings.map((s) => s.date)).toEqual(["2027-02-15", "2027-02-19"]);
    expect(nextSipWindow({ now: new Date("2027-01-18T20:00:00Z") })?.opens).toBe("2027-01-04");
    const march = nextSipWindow({ now: new Date("2027-01-19T10:00:00Z") });
    expect([march?.opens, march?.closes, march?.sittings.length, march?.unconfirmed.length]).toEqual(["2027-01-25", "2027-02-08", 2, 0]);
    expect(nextSipWindow({ now: new Date("2027-02-09T10:00:00Z") })?.opens).toBe("2027-03-15");
    const held = nextSipWindow({ now: new Date("2027-01-19T10:00:00Z") }, calendarRows(HELD_SITTINGS));
    expect([held?.opens, held?.unconfirmed.length]).toEqual(["2027-03-15", 2]);
    expect(nextSipWindow({ now: new Date("2026-12-30T10:00:00Z"), date: "2027-04-27", exam: "sip4a" })?.opens).toBe("2027-03-15");
  });

  it("while the dates are frozen only the free start stays", async () => {
    at("2026-12-30T10:00:00Z"); vi.stubEnv("DATE_WATCH_FREEZE", "true");
    for (const name of Object.keys(PAGES)) {
      const b = block(await PAGES[name]("de"));
      expect(b, name).toContain("/login?");
      expect(b.replace(/<[^>]*>/g, " "), name).not.toMatch(/20\d{2}|Januar|Februar/);
    }
  });

  it("no date is written in the component", () => {
    for (const f of ["src/components/exam-calendar/SipStart.tsx", "src/lib/exam-calendar/sip-window.ts"]) expect(readFileSync(f, "utf8")).not.toMatch(/20\d{2}-\d{2}/);
  });
});
