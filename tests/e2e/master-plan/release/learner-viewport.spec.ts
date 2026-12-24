import { expect, test, type Page } from "@playwright/test";
import { prepare, type Variant } from "./release-harness";

/** Synthetic API, local server only (release-harness). */
const phone = (width: number, height: number, lang: "de" | "en" = "de"): Variant => ({ width, height, lang, dark: false });

/**
 * Inside a quiz round: the next question opens at its top, an accepted last free
 * answer is not called refused, a lost connection is not "all done", and an answer
 * that waits on the device counts once.
 */
test.describe("quiz round", () => {
  const LONG = Array.from({ length: 12 }, () => "Synthetische Erklärung für den Test mit genug Text, damit die Seite nach unten wächst.").join("\n\n");
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

  /** A new single-choice question per request, option A correct. `after` replaces the answer from that request on. */
  async function questionStream(page: Page, after?: { from: number; body: unknown }) {
    let served = 0;
    await page.route("**/api/questions?**", async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.has("countOnly")) return route.fulfill(json({ count: 400 }));
      if (after && served >= after.from) return route.fulfill(json(after.body));
      const n = ++served;
      const choices = ["A", "B", "C", "D", "E"].map((text, i) => ({ text: `Antwort ${text}`, correct: i === 0 }));
      return route.fulfill(json([{
        id: 300_000 + n, topic: "Innere Medizin", exam_type: "kenntnispruefung", n_correct: 1, answer: "Antwort A", explanation: LONG,
        question: `Frage Nummer ${n}: Eine 54-jährige Patientin kommt mit Belastungsdyspnoe. Welche Aussage trifft zu?`, options: choices, choices,
      }]));
    });
  }
  const answer = (page: Page, letter: string) => page.getByRole("button", { name: new RegExp(`Antwort ${letter}`) }).first().click();
  const next = (page: Page) => page.getByRole("button", { name: "Nächste Frage" });

  for (const [w, h] of [[390, 664], [375, 667]] as const) {
    test(`the next question is readable at once at ${w}x${h}`, async ({ page, context }) => {
      await page.setViewportSize({ width: w, height: h });
      await prepare(context, page, phone(w, h), { signedIn: true, tier: "pro" });
      await questionStream(page);
      await page.goto("/quiz?limit=5");
      const stem = page.locator("[data-question-heading]");
      await expect(stem).toContainText("Frage Nummer 1:");
      // The first question leaves the page where it opened.
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await expect(stem).not.toBeFocused();
      for (let n = 1; n <= 3; n++) {
        await answer(page, "A");
        await expect(next(page)).toBeVisible();
        // The learner reads to the end of the explanation, then taps the sticky button.
        await page.evaluate(() => window.scrollTo(0, 700));
        await page.waitForTimeout(400);
        await next(page).click();
        await expect(stem).toContainText(`Frage Nummer ${n + 1}:`);
        await page.waitForTimeout(600);
        const box = await stem.evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
        const navTop = await page.locator(".bottom-nav").evaluate((el) => el.getBoundingClientRect().top);
        expect(box.top, `question ${n + 1}: stem below the top edge`).toBeGreaterThanOrEqual(0);
        expect(box.bottom, `question ${n + 1}: stem above the bottom bar`).toBeLessThanOrEqual(navTop);
        await expect(stem).toBeFocused();
      }
    });
  }

  test("the last free answer ends in the free limit, not in a refusal", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepare(context, page, phone(390, 844), { signedIn: true, tier: "free" });
    await questionStream(page, { from: 1, body: { paywallHit: true, seen: 150, limit: 150 } });
    await page.goto("/quiz?limit=5");
    await answer(page, "A");
    await expect(next(page)).toBeVisible();
    await page.waitForTimeout(400);
    await next(page).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: "Später" }).click();
    await expect(sheet).toHaveCount(0);
    await page.waitForTimeout(600);
    await expect(page.getByText("Ihr Zugang erlaubt diese Antwort nicht")).toHaveCount(0);
    await expect(sheet).toHaveCount(0);
    // The card itself needs NEXT_PUBLIC_FREE_WALL_UPGRADE in the build (paywall-deadend.spec.ts).
    if (process.env.FREE_WALL_BUILD === "1") await expect(page.getByTestId("free-wall-card")).toContainText("150");
  });

  test("a lost connection says so and the round goes on when it returns", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepare(context, page, phone(390, 844), { signedIn: true, tier: "pro" });
    await questionStream(page);
    await page.goto("/quiz?limit=5&practiceMode=unseen");
    const stem = page.locator("[data-question-heading]");
    await answer(page, "A");
    await expect(next(page)).toBeVisible();
    await page.waitForTimeout(400); // the next question is fetched ahead
    await context.setOffline(true);
    await next(page).click();
    await expect(stem).toContainText("Frage Nummer 2:");
    await answer(page, "A");
    await next(page).click();
    await expect(page.getByText(/sobald Sie wieder online sind/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Erneut versuchen" })).toBeVisible();
    await expect(page.getByText(/Alle verfügbaren Fragen|Keine Fragen verfügbar/)).toHaveCount(0);
    await context.setOffline(false);
    await expect(stem).toContainText("Frage Nummer 3:", { timeout: 10_000 });
    await expect(page.getByText("2 von 5 in dieser Sitzung")).toBeVisible();
  });

  test("a mistakes round that loses its connection at the last mistake still ends with its result", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepare(context, page, phone(390, 844), { signedIn: true, tier: "pro" });
    await questionStream(page, { from: 1, body: [] });
    await page.goto("/quiz?practiceMode=wrong");
    await answer(page, "A");
    await expect(next(page)).toBeVisible();
    await page.waitForTimeout(400);
    await context.setOffline(true);
    await next(page).click();
    await expect(page.getByRole("button", { name: "Erneut versuchen" })).toBeVisible();
    await context.setOffline(false);
    // Back online the server has no further open mistake.
    await expect(page.getByText(/1 von 1 richtig/).first()).toBeVisible({ timeout: 10_000 });
    // The round never had a length, so its result names none.
    await expect(page.getByText("1 Frage bearbeitet")).toBeVisible();
    // "Üben" opens the builder from here, and its round has the length it shows.
    await page.locator(".bottom-nav").getByRole("link", { name: "Üben" }).click();
    const begin = page.getByRole("button", { name: /Test starten \((bis zu )?20 Fragen\)/ });
    await expect(begin).toBeVisible();
    await page.unroute("**/api/questions?**");
    await questionStream(page);
    await begin.click();
    await expect(page.locator("[data-question-heading]")).toContainText("Frage Nummer 1:");
    await expect(page.getByText("/ 20", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("Keine Fragen verfügbar")).toHaveCount(0);
  });

  test("a round of chosen questions ends with its result when one of them is no longer served", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepare(context, page, phone(390, 844), { signedIn: true, tier: "pro" });
    await questionStream(page, { from: 1, body: [] });
    await page.goto("/quiz?ids=300001,300002");
    await answer(page, "A");
    await next(page).click();
    await expect(page.getByText(/1 von 1 richtig/).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Keine Fragen verfügbar")).toHaveCount(0);
  });

  test("a load of a closed round changes nothing in the next one", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepare(context, page, phone(390, 844), { signedIn: true, tier: "pro" });
    let served = 0;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/questions?**", async (route) => {
      if (new URL(route.request().url()).searchParams.has("countOnly")) return route.fulfill(json({ count: 400 }));
      const n = ++served;
      if (n === 2) await route.abort("failed").catch(() => {}); // the prefetch: the tap has to load by itself
      else {
        if (n === 3) await held;
        const choices = ["A", "B", "C"].map((text, i) => ({ text: `Antwort ${text}`, correct: i === 0 }));
        await route.fulfill(json([{ id: 300_000 + n, topic: "Innere Medizin", exam_type: "kenntnispruefung", n_correct: 1, answer: "Antwort A", explanation: "Synthetisch.", question: `Frage Nummer ${n}: Welche Aussage trifft zu?`, options: choices, choices }])).catch(() => {});
      }
    });
    await page.goto("/quiz?setup=1");
    const begin = page.getByRole("button", { name: /Test starten/ });
    await begin.click();
    await answer(page, "A");
    await next(page).click();
    await expect.poll(() => served).toBe(3);
    await page.getByRole("button", { name: "Quiz verlassen" }).click();
    await begin.click();
    const stem = page.locator("[data-question-heading]");
    await expect(stem).toContainText("Frage Nummer 4:");
    release();
    await page.waitForTimeout(500);
    await expect(stem).toContainText("Frage Nummer 4:");
  });

  test("an answer whose save drops counts once in the round and its result", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepare(context, page, phone(390, 844), { signedIn: true, tier: "pro" });
    await questionStream(page);
    const posts: string[] = [];
    let dropped = false;
    await page.route("**/api/answer", async (route) => {
      const body = route.request().postDataJSON() as { questionId: number; requestId: string };
      posts.push(body.requestId);
      if (body.questionId === 300_002 && !dropped) { dropped = true; return route.abort("connectionreset"); }
      return route.fulfill(json({ saved: true, xp: 10 }));
    });
    await page.goto("/quiz?limit=3");
    await answer(page, "A");
    await next(page).click();
    await expect(page.locator("[data-question-heading]")).toContainText("Frage Nummer 2:");
    await answer(page, "B");
    await expect(page.getByText("2 von 3 in dieser Sitzung")).toBeVisible();
    const trail = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("medpruef-quiz-v4:")).map(([, value]) => (JSON.parse(value) as { answered: { id: number }[] }).answered.map((a) => a.id)));
    expect(trail).toEqual([[300_001, 300_002]]);
    await next(page).click();
    await expect(page.locator("[data-question-heading]")).toContainText("Frage Nummer 3:");
    await answer(page, "A");
    // The queued answer is sent again under its own key and is not counted a second time.
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => posts.length, { timeout: 25_000 }).toBeGreaterThanOrEqual(4);
    expect(new Set(posts).size).toBe(3);
    await expect(page.getByText("3 von 3 in dieser Sitzung")).toBeVisible();
    await page.getByRole("button", { name: "Quiz beenden" }).click();
    await expect(page.getByText(/2 von 3 richtig/).first()).toBeVisible();
    await expect(page.getByText("67 %")).toBeVisible();
  });
});
