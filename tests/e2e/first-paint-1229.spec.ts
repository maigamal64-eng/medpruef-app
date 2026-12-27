import { test, expect, type Page, type Route } from "@playwright/test";

/** Sign-in and find-your-path while the script files are still on their way (a-first-paint-1229). */
test.use({ serviceWorkers: "block" });

async function slow(page: Page, base: string, stored: Record<string, string>) {
  const held: Route[] = [];
  let open = false;
  await page.addInitScript((s) => { if (!sessionStorage.getItem("seeded")) { for (const k in s) localStorage.setItem(k, s[k]); sessionStorage.setItem("seeded", "1"); } }, stored);
  const wrong: string[] = [];
  page.on("console", (m) => { if (/hydrat|did not match|Minified React error #(418|423|425)/i.test(m.text())) wrong.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => wrong.push(String(e).slice(0, 200)));
  await page.route("**/*", (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== new URL(base).origin) return route.abort();
    if (request.resourceType() === "script" && !open) { held.push(route); return; }
    return route.continue();
  });
  return { wrong, arrive: async () => { open = true; for (const r of held.splice(0)) await r.continue().catch(() => {}); } };
}

for (const lang of ["de", "en"] as const) {
  test(`sign-up in ${lang}: readable, typed values survive, no submit into the address`, async ({ page, baseURL }) => {
    const net = await slow(page, baseURL!, { "medpruef-lang": lang });
    const address = "/login?mode=register&exam=pharma&next=%2Fquiz%3FexamSource%3Dpharma";
    await page.goto(address, { waitUntil: "commit" });
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator('button[type="submit"]').first()).toHaveText(lang === "de" ? /Konto erstellen/ : /Create account/, { useInnerText: true });
    expect(await page.locator("main").innerText()).not.toMatch(lang === "de" ? /Create account/ : /Konto erstellen/);
    await page.locator('[name="given-name"]').fill("Mona");
    await page.locator('[name="email"]').fill("mona@example.test");
    await page.locator('[name="password"]').fill("made-up-1234");
    await page.locator('[name="password"]').press("Enter");
    await page.waitForTimeout(300);
    expect(page.url()).toContain("exam=pharma");
    expect(page.url()).not.toContain("made-up-1234");
    await net.arrive();
    await expect(page.locator(".mp-first-de")).toHaveCount(0, { timeout: 30000 });
    await expect(page.locator('[name="given-name"]')).toHaveValue("Mona");
    await expect(page.locator('[name="email"]')).toHaveValue("mona@example.test");
    await expect(page.locator('[name="password"]')).toHaveValue("made-up-1234");
    await expect(page).toHaveURL(/exam=pharma/);
    await expect(page).toHaveURL(/next=/);
    expect(net.wrong).toEqual([]);
  });

  test(`a tab and a card tapped early count in ${lang}`, async ({ page, baseURL }) => {
    const net = await slow(page, baseURL!, { "medpruef-lang": lang });
    await page.goto("/login?mode=register", { waitUntil: "commit" });
    await page.locator('[role=group] [data-early-tap="login"]').click();
    await net.arrive();
    await expect(page.locator('[name="given-name"]')).toHaveCount(0, { timeout: 30000 });
    expect(net.wrong).toEqual([]);
    const second = await page.context().newPage();
    const net2 = await slow(second, baseURL!, { "medpruef-lang": lang });
    await second.goto("/find-your-path", { waitUntil: "commit" });
    await expect(second.locator("h1")).toHaveText(lang === "de" ? /Welche Fragenbank/ : /Which question bank/, { useInnerText: true });
    await second.locator('[data-early-tap="pharma"]').click();
    await net2.arrive();
    await expect(second.locator('[data-early-tap="pharma"]')).toHaveAttribute("aria-pressed", "true", { timeout: 30000 });
    expect(net2.wrong).toEqual([]);
  });
}

test("a known account never sees sign-up first", async ({ page, baseURL }) => {
  const net = await slow(page, baseURL!, { "medpruef-lang": "de", medpruef_known_accounts: JSON.stringify([{ email: "known@example.test", lastUsedAt: "2026-12-01T00:00:00Z" }]) });
  await page.goto("/login?next=%2Fexam", { waitUntil: "commit" });
  await page.locator('[name="email"]').waitFor({ state: "attached" });
  await expect(page.locator('[name="given-name"]')).toBeHidden();
  await net.arrive();
  await expect(page.locator('[name="email"]')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('[name="given-name"]')).toHaveCount(0);
  expect(net.wrong).toEqual([]);
});

test("without JavaScript the start page, sign-in and the orientation still show", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  for (const path of ["/landing", "/login?mode=login", "/find-your-path"]) {
    await page.goto(baseURL + path);
    await expect(page.locator("h1").first(), path).toBeVisible();
    await expect(page.locator("[data-app-loading]"), path).toBeHidden();
  }
  await context.close();
});
