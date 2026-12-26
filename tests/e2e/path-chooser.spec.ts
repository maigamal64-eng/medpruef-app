import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });
for (const lang of ["de", "en"]) {
  for (const [width, height] of [[320, 480], [375, 812], [1440, 930]]) {
    test(`chooser respects consent and optional date in ${lang} at ${width}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript(l => localStorage.setItem("medpruef-lang", l), lang);
      await page.route("**/*", route => {
        const req = route.request();
        if (req.method() !== "GET" || new URL(req.url()).origin !== new URL(baseURL!).origin) return route.abort();
        return route.continue();
      });
      await page.goto("/find-your-path", { waitUntil: "domcontentloaded" });
      const chooser = page.locator(".mp-path-steps");
      await expect(chooser).toBeVisible();
      const notice = page.locator(".mp-cookie-bar");
      await expect(notice).toBeVisible();
      for (const item of await notice.locator("a, button").all()) await item.click({ trial: true });
      await chooser.locator("[data-path-panel] button[aria-pressed]").first().click();
      await chooser.getByRole("button", { name: lang === "de" ? "Weiter" : "Next", exact: true }).click();
      await expect(chooser.locator("h1")).toBeFocused();
      await page.locator('input[type="date"]').fill("2030-01-01");
      await chooser.getByRole("button", { name: /Ohne Datum weiterlernen|Continue studying without a date/ }).click();
      await expect(page).toHaveURL(/[?&]step=3(?:&|$)/);
      await expect(chooser.locator("h1")).toBeFocused();
      await page.goBack();
      await expect(page.locator('input[type="date"]')).toHaveValue("");
      await expect(chooser.locator("h1")).toBeFocused();
    });
  }
}
