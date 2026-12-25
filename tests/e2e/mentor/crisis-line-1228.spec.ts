import { expect, test, type Page } from "@playwright/test";
import { seedSession } from "../fixtures/session";
import { FIXTURE_FINAL_OK, FIXTURE_PACKAGES, FIXTURE_USAGE } from "../../../src/lib/mentor/fixtures";
import { CRISIS_REPLY } from "../../../src/lib/mentor/crisis-reply";

// a-mentor-cut-1228: the crisis line under a locked mentor field, and the call links in the crisis reply.
// API fakes only, every other host is blocked. Screenshots go to SHOTS when set.
// bypassCSP: the dev bundle uses eval, which the real policy refuses.
test.use({ browserName: "chromium", serviceWorkers: "block", video: "off", bypassCSP: true });
const SHOTS = process.env.CRISIS_SHOTS;
const USER = "82e7fccc-06b4-4c43-8146-127cf84ed8da";
const CONVERSATION = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
type Lang = keyof typeof CRISIS_REPLY;
type State = "credits" | "minute" | "resting" | "off" | "ok";

async function open(page: Page, o: { state: State; ui?: "de" | "en"; answer?: Lang; dark?: boolean; reply?: Lang; cookies?: "open" }) {
  await seedSession(page, { userId: USER, email: "mentor-crisis@example.invalid", tier: "pro" });
  await page.addInitScript(({ ui, answer, dark, key, cookies }) => {
    localStorage.setItem("medpruef-lang", ui);
    if (answer) localStorage.setItem(key, answer);
    localStorage.setItem("medpruef_theme", dark ? "dark" : "light");
    if (!cookies) localStorage.setItem("medpruef_cookies", "declined");
    const w = window as unknown as { shift: number };
    w.shift = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.shift += (e as unknown as { value: number }).value; }).observe({ type: "layout-shift", buffered: true });
  }, { ui: o.ui ?? "de", answer: o.answer, dark: !!o.dark, key: "medpruef_mentor_answer_lang", cookies: o.cookies });
  await page.context().route("**/*", (r) => (["localhost", "127.0.0.1"].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort()));
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/mentor/usage") return o.state === "off" ? route.fulfill({ status: 503, json: { error: "mentor_disabled" } }) : route.fulfill({ json: o.state === "credits" ? FIXTURE_USAGE.exhausted : FIXTURE_USAGE.ok });
    if (path === "/api/mentor/packages") return route.fulfill({ json: FIXTURE_PACKAGES });
    if (path === "/api/mentor/chat/history") return route.fulfill({ json: { conversation_id: null, messages: [] } });
    if (path === "/api/mentor/chat") {
      if (o.state === "minute") return route.fulfill({ status: 429, json: { error: "rate_limited", limit: "minute", retry_after_seconds: 4 } });
      if (o.state === "resting") return route.fulfill({ status: 503, json: { error: "mentor_resting" } });
      const text = CRISIS_REPLY[o.reply ?? "de"];
      return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ ...FIXTURE_FINAL_OK, conversation_id: CONVERSATION, charged: false, credits_used: 0, answer_blocks: [{ text, fact_ids: [] }], citations: [], next_actions: undefined })}\n\n` });
    }
    if (path === "/api/auth/me") return route.fulfill({ json: { user: { id: USER, role: "user", tier: "pro", email_status: "valid" } } });
    return route.fulfill({ json: {} });
  });
  await page.goto("/mentor");
}
const line = (page: Page) => page.locator("[data-crisis-line]");
const box = (page: Page) => page.locator("[data-mentor-composer] textarea");
async function send(page: Page) {
  await expect(page.locator("[data-mentor-composer] button.mp-btn--success")).toBeVisible();
  await box(page).fill("Test");
  await page.locator("[data-mentor-composer] button.mp-btn--success").click();
}
async function check(page: Page, scope = "[data-crisis-line]") {
  // Each link is judged where the learner taps it: scrolled into view, never behind the field or a button.
  for (const a of await page.locator(`${scope} a`).all()) {
    await a.scrollIntoViewIfNeeded();
    expect(await a.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return b.top >= 0 && b.bottom <= innerHeight && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === el;
    }), `${await a.getAttribute("href")} cannot be tapped`).toBe(true);
  }
  const r = await page.evaluate((s) => {
    const root = document.querySelector(s)!.getBoundingClientRect();
    return {
      wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      root: { top: root.top, bottom: root.bottom, left: root.left, right: root.right },
      vw: window.innerWidth, vh: window.innerHeight,
      links: [...document.querySelectorAll<HTMLAnchorElement>(`${s} a`)].map((a) => {
        const b = a.getBoundingClientRect();
        return { href: a.getAttribute("href"), h: b.height, w: b.width };
      }),
    };
  }, scope);
  expect(r.wide).toBeLessThanOrEqual(0);
  expect(r.root.left).toBeGreaterThanOrEqual(0);
  expect(r.root.right).toBeLessThanOrEqual(r.vw);
  for (const l of r.links) { expect(l.h).toBeGreaterThanOrEqual(44); expect(l.w).toBeGreaterThanOrEqual(44); }
  return r;
}
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 72 }); };

for (const [name, viewport] of [["375", { width: 375, height: 667 }], ["1280", { width: 1280, height: 800 }]] as const) {
  test.describe(`${name} px`, () => {
    test.use({ viewport });
    for (const dark of [false, true]) {
      test(`no credits, ${dark ? "dark" : "light"}: the line stands under the field, on screen`, async ({ page }) => {
        await open(page, { state: "credits", dark });
        await expect(line(page)).toBeVisible();
        const r = await check(page);
        expect(r.links.map((l) => l.href)).toEqual(["tel:142", "tel:116123"]);
        expect(r.root.bottom).toBeLessThanOrEqual(r.vh);
        expect(r.root.top).toBeGreaterThanOrEqual((await box(page).boundingBox())!.y + 44);
        await shot(page, `line-credits-${name}-${dark ? "dark" : "light"}-de`);
      });
    }
    test("the mentor rests, both ways", async ({ page }) => {
      await open(page, { state: "off", ui: "en" });
      await expect(line(page)).toBeVisible();
      await check(page);
      await shot(page, `line-resting-page-${name}-en`);
      await page.unrouteAll();
      await open(page, { state: "resting" });
      await expect(line(page)).toHaveCount(0);
      await send(page);
      await expect(line(page)).toBeVisible();
      await check(page);
    });
  });
}

test.describe("phone", () => {
  test.use({ viewport: { width: 375, height: 667 } });
  for (const answer of Object.keys(CRISIS_REPLY) as Lang[]) {
    test(`${answer}: line and reply, every number can be tapped`, async ({ page }) => {
      await open(page, { state: "credits", answer });
      await expect(line(page)).toHaveAttribute("lang", answer);
      await expect(line(page)).toHaveCSS("direction", answer === "ar" ? "rtl" : "ltr");
      await check(page);
      if (answer === "ar") await shot(page, "line-credits-375-light-ar");
      await page.unrouteAll();
      await open(page, { state: "ok", answer, reply: answer, dark: answer === "en" });
      await send(page);
      const reply = page.locator("[data-crisis-reply]");
      await expect(reply).toBeVisible();
      const r = await check(page, "[data-crisis-reply]");
      expect(new Set(r.links.map((l) => l.href))).toEqual(new Set(["tel:142", "tel:08001110111", "tel:116123", "tel:144", "tel:112"]));
      await expect(page.getByText(/^(Nicht berechnet|Not charged)$/)).toHaveCount(0);
      if (["de", "en", "ar"].includes(answer)) await shot(page, `reply-375-${answer}`);
    });
  }

  for (const state of ["credits", "off"] as const) {
    for (const answer of Object.keys(CRISIS_REPLY) as Lang[]) {
      test(`${answer}, ${state}: the open cookie question does not lie on the line`, async ({ page }) => {
        await open(page, { state, answer, cookies: "open" });
        await expect(page.locator(".mp-cookie-bar")).toBeVisible();
        await expect(line(page)).toBeVisible();
        // As the page stands, nothing scrolled.
        await expect.poll(() => line(page).locator("a").evaluateAll((links) => links.map((el) => {
          const b = el.getBoundingClientRect();
          return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === el;
        }))).toEqual([true, true]);
        if (answer === "de") await shot(page, `line-cookie-${state}-375-de`);
      });
    }
  }

  // Raw points only: the page may move between press and release, which click() would hide.
  for (const held of [80, 500]) {
    const press = async (page: Page, target: ReturnType<Page["locator"]>) => {
      const b = (await target.boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(held);
      await page.mouse.up();
    };
    test(`open cookie question, press of ${held} ms: Send sends on the first press`, async ({ page }) => {
      let sent = 0;
      page.on("request", (q) => { if (new URL(q.url()).pathname === "/api/mentor/chat") sent++; });
      await open(page, { state: "ok", cookies: "open" });
      await expect(page.locator(".mp-cookie-bar")).toBeVisible();
      await expect(page.locator("[data-mentor-composer] button.mp-btn--success")).toBeVisible();
      await box(page).fill("Test");
      await expect(page.locator(".mp-cookie-bar")).toBeHidden();
      await page.waitForTimeout(400);
      await press(page, page.locator("[data-mentor-composer] button.mp-btn--success"));
      await expect.poll(() => sent).toBe(1);
    });
    test(`open cookie question, press of ${held} ms: 142 answers the first press after the locked field`, async ({ page }) => {
      await open(page, { state: "credits", cookies: "open" });
      await expect(page.locator(".mp-cookie-bar")).toBeVisible();
      await expect(line(page)).toBeVisible();
      await page.evaluate(() => document.addEventListener("click", (e) => {
        const a = (e.target as Element).closest?.("a[href='tel:142']");
        if (a) { e.preventDefault(); (window as unknown as { called: number }).called = 1; }
      }, true));
      await press(page, box(page));
      await expect(page.locator(".mp-cookie-bar")).toBeHidden();
      await page.waitForTimeout(400);
      await press(page, line(page).locator("a[href='tel:142']"));
      await expect.poll(() => page.evaluate(() => (window as unknown as { called?: number }).called)).toBe(1);
      // The bar comes back afterwards and still lies on nothing.
      await expect(page.locator(".mp-cookie-bar")).toBeVisible();
    });
  }

  test("a short wait: the line comes with the lock, nothing moves when the wait ends", async ({ page }) => {
    await open(page, { state: "minute" });
    await expect(box(page)).toBeEditable();
    await page.waitForTimeout(500);
    const before = (await box(page).boundingBox())!.y;
    await send(page);
    await expect(line(page)).toBeVisible();
    const locked = (await line(page).boundingBox())!.y;
    await shot(page, "line-wait-375-light-de");
    await expect(box(page)).toBeEditable({ timeout: 10_000 });
    await expect(line(page)).toBeVisible();
    expect(Math.abs((await line(page).boundingBox())!.y - locked)).toBeLessThanOrEqual(1);
    console.log(`field y before ${before}, line height ${(await line(page).boundingBox())!.height}`);
  });

  test("layout shift with no credits", async ({ page }) => {
    await open(page, { state: "credits" });
    await expect(line(page)).toBeVisible();
    await page.waitForTimeout(800);
    const shift = await page.evaluate(() => (window as unknown as { shift: number }).shift);
    console.log(`cumulative layout shift, locked page: ${shift.toFixed(4)}`);
    expect(shift).toBeLessThan(0.1);
  });
});
