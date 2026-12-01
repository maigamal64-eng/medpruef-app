import { afterEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";

(globalThis as { React?: typeof React }).React = React;
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  redirect: (to: string) => { throw new Error(`NEXT_REDIRECT:${to}`); },
  usePathname: () => "/", useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => new URLSearchParams(),
}));
const landing = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/lib/de-kp/landing-read", () => ({ readLandingCases: landing.read }));
import { deKpCopy } from "@/lib/de-kp/copy";

const AUSTRIA = /MedUni|\bSIP\b|\bKMP\b|Stichprobentest|ÖÄK|Österreich|Oesterreich|\bWien\b|Vienna|Austria|Innsbruck/;
const BOUNDARY = [/\bofficial\b/i, /\boffiziell/i, /\breal\b/i, /\bgratis\b/i, /unlimited/i, /\bechte[rsnm]?\b/i];
const KEYS = ["heading", "question", "doctor", "dentist", "pharmacist", "caption", "thanksDoctor", "thanksDentist", "thanksPharmacist"] as const;
const root = path.resolve(__dirname, "../../..");

afterEach(() => { vi.unstubAllEnvs(); });

describe("landing with the poll", () => {
  const render = async (sp: Record<string, string> = {}) => {
    const { default: Page } = await import("@/app/kenntnispruefung-deutschland/page");
    return renderToStaticMarkup(await Page({ searchParams: Promise.resolve(sp) }));
  };
  it("renders the poll, its three buttons and the caption after the free case card, in DE and EN; free and plan hrefs unchanged", async () => {
    vi.stubEnv("DE_KP_ENABLED", "true");
    landing.read.mockResolvedValue({ freeSlug: "free-case", total: 29 });
    for (const lang of ["de", "en"] as const) {
      const html = await render(lang === "en" ? { lang: "en" } : {});
      const c = deKpCopy(lang).profession;
      for (const k of ["heading", "question", "doctor", "dentist", "pharmacist", "caption"] as const) expect(html).toContain(c[k]);
      expect(html.match(/data-profession="/g)).toHaveLength(3);
      expect(html.match(/aria-pressed="false"/g)).toHaveLength(3);
      expect(html).not.toContain(c.thanksDentist);
      expect(html.indexOf('aria-labelledby="free"')).toBeLessThan(html.indexOf("dekp-profession-poll"));
      expect(html.indexOf("dekp-profession-poll")).toBeLessThan(html.indexOf('aria-labelledby="plans"'));
      expect(html).toContain("utm_source=de_kp_landing&amp;utm_medium=site&amp;utm_campaign=free_case");
      expect(html).toContain("/kenntnispruefung-deutschland/plaene");
    }
    expect(readFileSync(path.join(root, "src/app/kenntnispruefung-deutschland/page.tsx"), "utf8").match(/<LandingViewTracker/g)).toHaveLength(1);
  });
  it("404s with the flag off", async () => {
    landing.read.mockResolvedValue({ freeSlug: null, total: 0 });
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("the layout renders the carry only while the flag is on", async () => {
    const src = readFileSync(path.join(root, "src/app/kenntnispruefung-deutschland/layout.tsx"), "utf8");
    expect(src).toMatch(/deKpEnabled\(\) && <ProfessionCarry/);
  });
});

describe("profession copy", () => {
  it("has every key in DE and EN with no dash, Austria word or boundary word", () => {
    for (const lang of ["de", "en"] as const) {
      const c = deKpCopy(lang).profession;
      for (const k of KEYS) expect(c[k], `${lang}.${k}`).toBeTruthy();
      const text = JSON.stringify(c);
      expect(text).not.toMatch(/[–—]/);
      expect(text).not.toMatch(AUSTRIA);
      for (const re of BOUNDARY) expect(text).not.toMatch(re);
    }
  });
  it("the dentist and pharmacist lines promise nothing", () => {
    for (const lang of ["de", "en"] as const) {
      const c = deKpCopy(lang).profession;
      for (const line of [c.thanksDentist, c.thanksPharmacist]) {
        expect(line).not.toMatch(/\d|€|\$|EUR/);
        expect(line).not.toMatch(/\b(bald|demnächst|soon|will launch)\b/i);
      }
    }
  });
});
