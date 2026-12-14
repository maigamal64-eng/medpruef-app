/**
 * a-explain-button-1214 (SPEC acceptance 2 and 4, e2e half). Stubbed APIs only: the flag route, usage,
 * questions and chat are Playwright route intercepts, nothing reaches production or Supabase. Every
 * non-localhost request is aborted. 375 and 1280, DE and EN, light and dark for the card walk.
 * Needs the app on BASE_URL (npm run dev); the session is seeded in localStorage.
 */
import { expect, test, type Page } from "@playwright/test";
import { seedSession } from "./fixtures/session";
import { buildMCQFromChoices } from "../../src/lib/mcq";
import { FIXTURE_FINAL_OK } from "../../src/lib/mentor/fixtures";

test.use({ browserName: "chromium", serviceWorkers: "block", video: "off" });
const USER = "00000000-0000-4000-8000-0000000a9e21";
const SHOTS = process.env.EXPLAIN_SHOTS ?? "tests/e2e/.artifacts/a-explain-button";
const choices = [
  { text: "Lithium", correct: true, position: 0 },
  { text: "Haloperidol", correct: false, position: 1 },
  { text: "Diazepam", correct: false, position: 2 },
];
const Q = {
  id: 111700, topic: "Psychiatrie", exam_type: "kmp_innsbruck", question: "Welches Medikament ist Mittel der ersten Wahl zur Phasenprophylaxe der bipolaren Störung?",
  answer: "Lithium", explanation: "Lithium senkt das Rückfallrisiko.", exam_dates: [], tags: [], difficulty: 2,
  choices, options: buildMCQFromChoices(choices), n_correct: 1,
};
const USAGE_OK = { state: "ok", credits_left: 20, messages_left_estimate: 20, sources: ["trial"], subscriptions: [], can_buy: true, admit_min_credits: 1, next_expiry: null };
const USAGE_NONE = { state: "none", credits_left: 0, messages_left_estimate: 0, sources: ["none"], subscriptions: [], can_buy: true, admit_min_credits: 1, next_expiry: null };
const LABEL = { de: "Frage erklären", en: "Explain this question" } as const;
const BACK = { de: "Zur Frage zurück", en: "Back to question" } as const;
const QUIZ = "/quiz?examSource=kmp_innsbruck&topic=Psychiatrie&practiceMode=unseen";

interface Setup { flag?: boolean; usage?: Record<string, unknown>; chatStatus?: number }
async function setup(page: Page, lang: "de" | "en", dark: boolean, o: Setup = {}) {
  const { flag = true, usage = USAGE_OK, chatStatus = 200 } = o;
  await seedSession(page, { userId: USER, tier: "free" });
  await page.addInitScript(({ lang, dark, user }) => {
    localStorage.setItem("practice_instant_hint:" + user, "3"); // the card's own first-cards hint is done, so ours may show
    localStorage.setItem("medpruef-lang", lang);
    localStorage.setItem("medpruef_theme", dark ? "dark" : "light");
    localStorage.setItem("medpruef_onboarding", JSON.stringify({ completedAt: "2026-10-01" }));
    localStorage.setItem("medpruef_cookies", "declined");
    localStorage.setItem("medpruef_exam_source", "kmp_innsbruck");
    localStorage.setItem("medpruef_whats_new_seen", "2026-04-22");
    localStorage.setItem("medpruef_survey_v1_completed", "true");
    localStorage.setItem("medpruef_orientation_modal_seen_v2", "1");
  }, { lang, dark, user: USER });
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.context().route("**/*", (route) => (["localhost", "127.0.0.1"].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort()));
  const chat: Array<Record<string, unknown>> = [];
  const flagReads: string[] = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/api/track") return route.fulfill({ json: { ok: true } });
    if (path === "/api/mentor/explain-button") { flagReads.push(path); return route.fulfill({ json: { on: flag } }); }
    if (path === "/api/questions" && route.request().method() === "GET") {
      if (url.searchParams.get("countOnly")) return route.fulfill({ json: { count: 13, freeTier: true, limit: 150 } });
      return route.fulfill({ json: [Q] });
    }
    if (path === "/api/answer") return route.fulfill({ json: { saved: true, xp: 10 } });
    if (path === "/api/mentor/availability") return route.fulfill({ json: { available: true } });
    if (path === "/api/mentor/usage") return route.fulfill({ json: usage });
    if (path === "/api/mentor/packages") return route.fulfill({ json: { packages: [] } });
    if (path === "/api/mentor/chat/history") return route.fulfill({ json: { conversation_id: null, messages: [] } });
    if (path === "/api/mentor/chat") {
      chat.push(route.request().postDataJSON());
      if (chatStatus !== 200) return route.fulfill({ status: chatStatus, json: { error: "invalid_input" } });
      return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ ...FIXTURE_FINAL_OK, answer_blocks: [{ text: "Erklärung der Begriffe." }], citations: [] })}\n\n` });
    }
    let json: unknown = {};
    if (path === "/api/auth/me") json = { user: { id: USER, first_name: "Fixture", tier: "free", role: "user" } };
    if (path === "/api/user/exam-preference") json = { activeExam: "kmp_innsbruck", examDate: null };
    if (path === "/api/user/onboarding-state") json = { completed_at: "2026-10-01T00:00:00Z", skipped_at: null };
    if (path === "/api/announcements/state") json = { qsAnsweredTotal: 0, sessionCount: 1, orientationModalSeenAt: "2026-01-01", whatsNewSeenAt: "2026-01-01", feedbackSurveyShownAt: "2026-01-01" };
    return route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR_FAILED|favicon|clarity|google/i.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  return { chat, flagReads, errors };
}
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const lang of ["de", "en"] as const) for (const dark of [false, true]) for (const width of [375, 1280]) {
  const tag = `${lang}-${dark ? "dark" : "light"}-${width}`;

  test(`flag on: one button before and after answering, sheet over the card, back to the same card ${tag}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    const { chat, errors } = await setup(page, lang, dark);
    await page.goto(QUIZ);
    const button = page.locator("[data-explain-button]");
    await expect(button).toHaveCount(1, { timeout: 20_000 });
    await expect(button).toHaveText(LABEL[lang]);
    await expect(page.locator("[data-mentor-entry]")).toHaveCount(0);
    // acceptance 2: in the first viewport, at least 44 px tall, under the stem
    const box = (await button.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    const stem = (await page.locator("[data-question-text]").boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(stem.y + stem.height - 1);
    await expect(page.locator("[data-explain-hint]")).toHaveCount(1);
    expect(await noOverflow(page)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/card-before-${tag}.png` });

    await button.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("[data-mentor-question-card]")).toBeVisible({ timeout: 15_000 });
    // R13 layout: over the card, not inside it. Full screen on a phone, a 480 px right panel from lg; nothing (nav, banner) on top.
    const vp = page.viewportSize()!;
    const dbox = (await dialog.boundingBox())!;
    if (width < 1024) {
      expect(Math.round(dbox.x)).toBe(0);
      expect(Math.round(dbox.width)).toBe(vp.width);
      expect(Math.abs(dbox.height - vp.height)).toBeLessThanOrEqual(2);
    } else {
      expect(Math.round(dbox.width)).toBe(480);
      expect(Math.round(dbox.x + dbox.width)).toBe(vp.width);
      expect(Math.abs(dbox.height - vp.height)).toBeLessThanOrEqual(2);
    }
    const covered = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest("[role='dialog']"), { x: Math.round(dbox.x + dbox.width / 2), y: vp.height - 8 });
    expect(covered).toBe(true);
    await expect(dialog.getByRole("textbox")).toHaveValue(/./, { timeout: 15_000 });
    await page.screenshot({ path: `${SHOTS}/sheet-${tag}.png` });
    await dialog.getByRole("button", { name: /senden|send/i }).first().click();
    await expect.poll(() => chat.length, { timeout: 15_000 }).toBe(1);
    expect(chat[0]).toMatchObject({ mode: "explain", question_id: 111700, answered: false, explain_action: "question", entry: "question" });
    expect(chat[0]).not.toHaveProperty("selected_option_text");
    expect(chat[0]).not.toHaveProperty("was_correct");

    // close: back on the same unanswered card; the hint is gone for good
    await dialog.getByRole("button", { name: BACK[lang] }).first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("[data-question-text]")).toContainText("Phasenprophylaxe");
    await expect(page.locator("[data-explain-button]")).toHaveCount(1);
    await expect(page.locator("[data-explain-hint]")).toHaveCount(0);

    // answer: the button moves under the feedback strip, still exactly one, no old entry
    await page.getByText("Haloperidol").first().click();
    await expect(page.locator("[data-explain-button='answer']")).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator("[data-explain-button]")).toHaveCount(1);
    await expect(page.locator("[data-mentor-entry]")).toHaveCount(0);
    await page.locator("[data-explain-button='answer']").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/card-after-${tag}.png` });
    expect(await noOverflow(page)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test("phone back button closes the sheet and leaves the card intact", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await setup(page, "de", false);
  await page.goto(QUIZ);
  await page.locator("[data-explain-button]").click({ timeout: 20_000 });
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/quiz/);
  await expect(page.locator("[data-question-text]")).toContainText("Phasenprophylaxe");
});

test("Escape closes the sheet", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await setup(page, "en", false);
  await page.goto(QUIZ);
  await page.locator("[data-explain-button]").click({ timeout: 20_000 });
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const lang of ["de", "en"] as const) for (const width of [375, 1280]) {
  test(`acceptance 4: a free account with no lot sees the credits panel, no price, working /pricing link, back to the same card ${lang}-${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    const { chat, errors } = await setup(page, lang, false, { usage: USAGE_NONE });
    await page.goto(QUIZ);
    await page.locator("[data-explain-button]").click({ timeout: 20_000 });
    const panel = page.locator("[data-explain-credits-panel]");
    await expect(panel).toBeVisible({ timeout: 15_000 });
    const text = (await panel.innerText()).replace(/\s+/g, " ");
    expect(text).not.toMatch(/€|EUR\b|Euro/i);
    expect(text).not.toMatch(/\d/);
    await expect(panel.getByRole("link", { name: lang === "de" ? "Tarife ansehen" : "See plans" })).toHaveAttribute("href", "/pricing");
    await page.screenshot({ path: `${SHOTS}/panel-${lang}-${width}.png` });
    await panel.getByRole("button", { name: BACK[lang] }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("[data-question-text]")).toContainText("Phasenprophylaxe");
    await expect(page.locator("[data-explain-button='stem']")).toHaveCount(1);
    expect(chat).toHaveLength(0);
    expect(errors).toEqual([]);
  });
}

test("the hint never shows again after one tap on the button, and after Verstanden", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await setup(page, "de", false);
  await page.goto(QUIZ);
  await expect(page.locator("[data-explain-hint]")).toHaveCount(1, { timeout: 20_000 });
  await page.getByRole("button", { name: "Verstanden" }).click();
  await expect(page.locator("[data-explain-hint]")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("[data-explain-button]")).toHaveCount(1, { timeout: 20_000 });
  await expect(page.locator("[data-explain-hint]")).toHaveCount(0);
});

test("acceptance 1: flag off, today's card: no button, no hint, the v1 entry only after answering", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { flagReads } = await setup(page, "de", false, { flag: false });
  await page.goto(QUIZ);
  await page.getByText("Haloperidol").first().click({ timeout: 20_000 });
  await expect(page.locator("[data-mentor-entry]").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("[data-explain-button]")).toHaveCount(0);
  await expect(page.locator("[data-explain-hint]")).toHaveCount(0);
  expect(flagReads.length).toBeGreaterThan(0);
});

test("a 400 on a question turn (the flag went off) leaves the sheet for today's entry", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await setup(page, "de", false, { chatStatus: 400 });
  await page.goto(QUIZ);
  await page.locator("[data-explain-button]").click({ timeout: 20_000 });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox")).toHaveValue(/./, { timeout: 15_000 });
  await dialog.getByRole("button", { name: /senden|send/i }).first().click();
  await expect(page).toHaveURL(/\/mentor\?mode=explain&question_id=111700&answered=0/, { timeout: 15_000 });
});
