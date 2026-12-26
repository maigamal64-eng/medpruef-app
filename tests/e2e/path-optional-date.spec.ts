import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });
for (const lang of ["de", "en"]) {
  test(`skipping the study date clears it and advances a step in ${lang}`, async ({ page, baseURL }) => {
    await page.addInitScript(l => localStorage.setItem("medpruef-lang", l), lang);
    await page.route("**/*", route => {
      const req = route.request();
      if (req.method() !== "GET" || new URL(req.url()).origin !== new URL(baseURL!).origin) return route.abort();
      return route.continue();
    });
    await page.goto("/find-your-path", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /SIP4a \/ SIP5a (Wien|Vienna)/ }).first().click();
    await page.getByRole("button", { name: lang === "de" ? "Weiter" : "Next", exact: true }).click();
    const date = page.locator('input[type="date"]');
    await date.fill("2030-01-01");
    await page.getByRole("button", { name: /Ohne Datum weiterlernen|Continue studying without a date/ }).click();
    await expect(page).toHaveURL(/[?&]step=3(?:&|$)/);
    await expect(date).toHaveCount(0);
    await page.goBack();
    await expect(date).toHaveValue("");
  });
}
