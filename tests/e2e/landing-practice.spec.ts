/** Use the matching browser/build switches when running this against a local server. */
import { expect, test } from "@playwright/test";

const selftest = process.env.PUBLIC_SELFTEST_ENABLED === "true";
const campaign = process.env.NEXT_PUBLIC_ARRIVAL_EXAM_PICKER === "true";

test.use({ serviceWorkers: "block", viewport: { width: 375, height: 812 } });

test("a slow script cannot hide the practice sheet or the calendar", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width: 375, height: 812 } });
  try {
    const page = await context.newPage();
    await page.goto("/landing", { waitUntil: "domcontentloaded" });
    for (const item of [page.locator("h1"), page.getByTestId("practice-start"), page.locator("#termine h2").first()]) {
      await expect(item).toBeVisible();
      // Visibility alone accepts opacity 0, including on a parent.
      expect(await item.evaluate(el => {
        for (let n: Element | null = el; n; n = n.parentElement) if (Number(getComputedStyle(n).opacity) === 0) return false;
        return true;
      })).toBe(true);
    }
  } finally { await context.close(); }
});

for (const lang of ["de", "en"]) {
  test(`${lang}: free sample and timed self-check follow the chosen exam`, async ({ page }) => {
    await page.addInitScript(l => localStorage.setItem("medpruef-lang", l), lang);
    await page.goto("/landing");
    const picker = page.getByTestId("arrival-exam-picker");
    const start = page.getByTestId("practice-start");
    const timed = page.getByTestId("selftest-entry");
    await expect(picker.getByRole("radio")).toHaveCount(3);
    await expect(picker.getByRole("radio").first()).toBeEnabled();
    await expect(page.locator(".lp-root")).toHaveAttribute("lang", lang);
    await page.evaluate(() => document.fonts.ready);
    for (const bank of ["kenntnispruefung", "kmp_innsbruck", "pharma"]) {
      await picker.locator(`input[value="${bank}"]`).check();
      const url = new URL((await start.getAttribute("href"))!, page.url());
      expect(url.searchParams.get("exam")).toBe(bank);
      expect(url.searchParams.get("intent")).toBe("free");
      expect(url.searchParams.get("next")).toBe(`/quiz?examSource=${bank}&practiceMode=unseen`);
      const supportsTest = selftest && bank !== "pharma";
      await expect(timed).toHaveCount(supportsTest ? 1 : 0);
      if (supportsTest) {
        const link = new URL((await timed.getAttribute("href"))!, page.url());
        expect(link.searchParams.get("bank")).toBe(bank);
        expect(link.searchParams.get("from")).toBe("landing");
        expect(link.searchParams.get("lang") ?? "de").toBe(lang);
      }
      for (const action of supportsTest ? [start, timed] : [start]) {
        await expect(action).toBeInViewport({ ratio: 1 });
        const box = (await action.boundingBox())!;
        const bar = await page.locator(".mp-cookie-bar:visible").first().boundingBox({ timeout: 1000 }).catch(() => null);
        expect(box.y + box.height).toBeLessThanOrEqual(bar?.y ?? 812);
      }
    }
    await page.reload();
    await expect(picker.locator('input[value="pharma"]')).toBeChecked();
    await page.goto("/?examSource=kmp_innsbruck");
    await expect(picker.locator(`input[value="${campaign ? "kmp_innsbruck" : "pharma"}"]`)).toBeChecked();
  });
}

test("keyboard can change banks and dismiss the phone navigation", async ({ page }) => {
  await page.goto("/landing");
  const radios = page.getByTestId("arrival-exam-picker").getByRole("radio");
  await expect(radios.first()).toBeEnabled();
  await radios.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(radios.nth(1)).toBeChecked();
  const menu = page.locator('nav button[aria-haspopup="dialog"]').first();
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
});
