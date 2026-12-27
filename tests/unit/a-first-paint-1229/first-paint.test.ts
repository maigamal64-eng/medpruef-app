import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";

vi.stubGlobal("React", React);

/** The HTML the server sends, before any script file has arrived. */
let query = "";
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(query),
  useRouter: () => ({ push() {}, replace() {}, back() {} }),
  usePathname: () => "/login",
}));

async function login(q: string): Promise<string> {
  query = q;
  const { default: Page } = await import("@/app/login/page");
  return renderToString(React.createElement(Page));
}
const fields = (html: string) => [...html.matchAll(/<input[^>]*name="([^"]+)"/g)].map((m) => m[1]);

beforeEach(() => { query = ""; });

describe("/login without scripts", () => {
  it("sign-up carries heading, fields and button in both languages", async () => {
    const html = await login("mode=register");
    expect(html).toMatch(/<h1[^>]*>MedPrüf<\/h1>/);
    expect(fields(html)).toEqual(expect.arrayContaining(["given-name", "family-name", "email", "password"]));
    expect(html).toContain("Konto erstellen");
    expect(html).toContain("Create account");
  });
  it("sign-in carries heading and its two fields only", async () => {
    const html = await login("mode=login");
    expect(html).toMatch(/<h1[^>]*>MedPrüf<\/h1>/);
    expect(fields(html)).toEqual(["email", "password"]);
  });
  it("the form never submits into the address: post, guarded before the scripts are ready", async () => {
    const html = await login("mode=register");
    const form = html.match(/<form[^>]*>/)![0];
    expect(form).toContain('method="post"');
    expect(form).toContain("data-prehydration-guard");
    expect(html.indexOf("__mpLoginReady")).toBeGreaterThan(-1);
    expect(html.indexOf("__mpLoginReady")).toBeLessThan(html.indexOf("<form"));
  });
  it("a reason opens sign-in and names the target", async () => {
    const html = await login("reason=signin_required&next=%2Fmistakes");
    expect(fields(html)).toEqual(["email", "password"]);
    expect(html).toContain('role="status"');
  });
  it("a failed Telegram link explains itself and shows the code field at once", async () => {
    const html = await login("reason=telegram_expired");
    expect(html).toContain('data-testid="tg-expired"');
    expect(html).toContain('name="one-time-code"');
  });
  it("unknown query values change nothing", async () => {
    const strip = (h: string) => h.replace(/<script[^]*?<\/script>/g, "").replace(/id="[^"]*"|for="[^"]*"|aria-describedby="[^"]*"/g, "");
    const odd = await login("mode=%3Cscript%3E&intent=evil&exam=evil&next=https%3A%2F%2Fevil.example");
    expect(odd).not.toContain("evil");
    expect(strip(odd)).toBe(strip(await login("")));
  });
  it("every visible word comes in both languages, so nobody reads German first and English after", async () => {
    const html = await login("mode=register&intent=free");
    const de = html.match(/class="mp-first-de[ "]/g) ?? [];
    const en = html.match(/class="mp-first-en[ "]/g) ?? [];
    expect(de.length).toBeGreaterThan(12);
    expect(en.length).toBe(de.length);
  });
});

describe("/find-your-path without scripts", () => {
  it("carries the first question with its four answers in both languages", async () => {
    const { default: Page } = await import("@/app/find-your-path/page");
    const html = renderToString(React.createElement(Page));
    expect(html.match(/<h1/g)).toHaveLength(1);
    const { t } = await import("@/lib/i18n");
    const escaped = (s: string) => s.replace(/&/g, "&amp;").replace(/'/g, "&#x27;").replace(/"/g, "&quot;");
    for (const key of ["fyp_s1_title", "fyp_s1_sub", "fyp_route_kp_name", "fyp_route_stp_name", "fyp_route_pharma_name", "fyp_route_unsure_name", "fyp_next"] as const)
      for (const lang of ["de", "en"] as const) expect(html).toContain(escaped(t(key, lang)));
  });
});

describe("a choice tapped before the scripts are ready", () => {
  it("is remembered by both pages and taken once", async () => {
    const { EARLY_TAP_SCRIPT, takeEarlyTap } = await import("@/components/FirstPaint");
    let onClick: (e: unknown) => void = () => {};
    const w: Record<string, unknown> = {};
    new Function("window", "document", EARLY_TAP_SCRIPT)(w, { addEventListener: (_: string, fn: typeof onClick) => { onClick = fn; } });
    const tap = (value: string | null) => onClick({ target: { closest: () => (value ? { getAttribute: () => value } : null) } });
    tap("pharma"); tap(null);
    vi.stubGlobal("window", w);
    expect(takeEarlyTap()).toBe("pharma");
    tap("unsure");
    expect(takeEarlyTap()).toBeNull();
    vi.stubGlobal("window", undefined);
    const taps = (html: string) => [...html.matchAll(/data-early-tap="([^"]+)"/g)].map((m) => m[1]);
    expect(taps(await login("mode=register"))).toEqual(["login", "register", "login"]);
    const { default: Path } = await import("@/app/find-your-path/page");
    expect(taps(renderToString(React.createElement(Path)))).toEqual(["kenntnispruefung", "kmp_innsbruck", "pharma", "unsure"]);
  });
});

describe("the app wide loading page without JavaScript", () => {
  it("steps aside and the streamed page shows; with JavaScript nothing changes", async () => {
    const { readFileSync } = await import("node:fs");
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).toMatch(/<noscript><style dangerouslySetInnerHTML=\{\{ __html: NO_SCRIPT_STYLE \}\} \/><\/noscript>/);
    expect(layout.match(/NO_SCRIPT_STYLE/g)).toHaveLength(2);
    const { default: Loading } = await import("@/app/loading");
    expect(renderToString(React.createElement(Loading))).toContain("data-app-loading");
  });
});
