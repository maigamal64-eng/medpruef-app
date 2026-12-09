import { expect, test } from "@playwright/test";

/**
 * a-hub-oesterreich-1208 (kr-1, acceptance 1): the Austria hub on a 375 px phone in
 * DE and EN (and AR when KP_OESTERREICH_AR_ENABLED is on), light and dark: the H1,
 * the direct answer, the route table and the FAQ render without horizontal scroll.
 * Not run in CI by default; run it against a local build (`npm run start`).
 */
const LANGS: Array<{ code: "DE" | "EN" | "AR"; h1: RegExp }> = [
  { code: "DE", h1: /Kenntnisprüfung Österreich/ },
  { code: "EN", h1: /Kenntnisprüfung in Austria/ },
  { code: "AR", h1: /Nostrifizierung/ },
];

for (const scheme of ["light", "dark"] as const) {
  test.describe(`hub on 375 px, ${scheme}`, () => {
    test.use({ viewport: { width: 375, height: 812 }, colorScheme: scheme });

    for (const { code, h1 } of LANGS) {
      test(`${code} renders without horizontal scroll`, async ({ page }) => {
        await page.goto("/kenntnispruefung-oesterreich");
        const toggle = page.getByRole("button", { name: code, exact: true });
        if ((await toggle.count()) === 0) { test.skip(code === "AR", "Arabic flag is off"); }
        await toggle.click();
        const panel = page.locator(`[data-hub-panel="${code.toLowerCase()}"]`);
        await expect(panel.getByRole("heading", { level: 1 })).toHaveText(h1);
        await expect(panel.locator("[data-hub-answer]")).toBeVisible();
        await expect(panel.locator("[data-hub-branches]")).toBeVisible();
        await expect(panel.locator("[data-hub-faq]")).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(1);
        const text = await panel.innerText();
        expect(text).not.toMatch(/[–—]/);
      });
    }
  });
}
