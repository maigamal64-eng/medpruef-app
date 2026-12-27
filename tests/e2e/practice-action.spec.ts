import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

// Synthetic markup only. Exercise the real sticky rules without learner data.
const globals = readFileSync("src/app/globals.css", "utf8").replace(/^@import .*$/gm, "");
const action = readFileSync("src/app/quiz/practice-action.css", "utf8");
for (const [width, height] of [[320, 480], [375, 667], [375, 812], [768, 1024]]) {
  test(`practice footer clears consent at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.setContent(`<!doctype html><html class="mp-consent-pending mp-cookie-visible"><body>
      <main class="main-content safe-area-top safe-area-bottom mp-quiz-main"><div style="height:180vh"></div>
      <button id="last">Last answer</button><p><a id="help" href="#help">Get help</a></p>
      <div class="mp-quiz-sticky-next" data-quiz-footer><button style="height:52px;width:100%">Next</button></div></main>
      <nav class="mp-bottom-nav" style="position:fixed;inset:auto 0 0;height:64px"></nav>
      <aside class="mp-cookie-bar" style="box-sizing:border-box">Consent</aside></body></html>`);
    await page.addStyleTag({ content: globals });
    await page.addStyleTag({ content: action });
    const bar = page.locator(".mp-cookie-bar");
    const footer = page.locator("[data-quiz-footer]");
    for (const withHelp of [false, true]) {
      await footer.locator("button").evaluate((b, on) => b.toggleAttribute("data-ai-help-row", on), withHelp);
      for (const pixels of [112, 152, 0]) {
        await bar.evaluate((el, size) => {
          el.style.height = size + "px";
          (el as HTMLElement).hidden = !size;
          const root = document.documentElement;
          root.classList.toggle("mp-cookie-visible", !!size);
          root.classList.toggle("mp-consent-pending", !!size);
          root.style.setProperty("--mp-cookie-h", size + "px");
          window.scrollTo({ top: 0, behavior: "instant" });
        }, pixels);
        const edge = (await (pixels ? bar : page.locator("nav")).boundingBox())!.y;
        const box = (await footer.boundingBox())!;
        expect(Math.abs(box.y + box.height - edge)).toBeLessThan(1);
        await footer.locator("button").click({ trial: true });
        for (const id of ["last", "help"]) {
          const target = page.locator("#" + id);
          await target.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
          await target.click({ trial: true });
        }
      }
    }
  });
}
