import { expect, test, type Page } from "@playwright/test";
import { apiFixture, prepare, trackErrors, USER_ID, type Variant } from "./release-harness";

/**
 * a-first-quiz-fix-1124. A free-intent email sign-up lands on /quiz with the first
 * question visible and no dialog; the confirm line is not on the quiz and no confirm
 * POST is made; quiz_screen (skeleton, question) and quiz_leave are logged for a new
 * account and nothing is logged for an old one. Home onboarding hold: the record
 * written at sign-up keeps Home free of the wizard only when the build has
 * NEXT_PUBLIC_FIRST_QUIZ_HOLD=true (set FIRST_QUIZ_HOLD_E2E=on to assert that case);
 * an old record or an answered trail always shows onboarding as today.
 * Every /api call is stubbed, the address is a reserved .invalid one, no mail is sent.
 * Local server only (release-harness).
 */

const VARIANTS: Variant[] = [
  { width: 375, height: 812, lang: "de", dark: true },
  { width: 375, height: 812, lang: "en", dark: false },
];
const E2E_EMAIL = "first-quiz-e2e@example.invalid";
const HOLD_ON = process.env.FIRST_QUIZ_HOLD_E2E === "on";

type Tracked = { type: string; data: Record<string, unknown> };

async function stubs(page: Page, opts: { createdAt: string; onboardingDone: boolean }) {
  const tracked: Tracked[] = [];
  const counts = { authPost: 0, confirmPost: 0, answers: 0 };
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (p === "/api/track") {
      for (const e of (req.postDataJSON() as { events?: Tracked[] } | null)?.events ?? []) tracked.push(e);
      return json({ ok: true });
    }
    if (p === "/api/auth" && req.method() === "POST") {
      counts.authPost++;
      return json({
        user: { id: USER_ID, email: E2E_EMAIL, role: "user", tier: "free", first_name: "Fixture", xp_total: 0, streak_count: 0, daily_goal: 20, created_at: opts.createdAt },
        gamification: { total_xp: 0, current_streak: 0, total_questions_answered: 0, total_correct: 0, daily_questions_today: 0 },
        sessionToken: "synthetic-release-token",
      });
    }
    if (p === "/api/email-confirm") {
      if (req.method() === "POST") counts.confirmPost++;
      return json({ enabled: true, pending: true, email: E2E_EMAIL });
    }
    if (p === "/api/auth/me") return json({ user: { id: USER_ID, first_name: "Fixture", tier: "free", role: "user", email_confirm: true, onboarding_completed_at: opts.onboardingDone ? "2026-10-01T00:00:00Z" : null }, fetched_at: new Date().toISOString() });
    if (p === "/api/user/onboarding-state") return json(opts.onboardingDone ? { completed_at: "2026-10-01T00:00:00Z", skipped_at: null } : { completed_at: null, skipped_at: null });
    if (p === "/api/answer") counts.answers++;
    const f = apiFixture(url, req.method(), { signedIn: true, tier: "free" });
    return f.status === 204 ? route.fulfill({ status: 204, body: "" }) : json(f.body, f.status);
  });
  return { tracked, counts };
}

for (const v of VARIANTS) {
  test(`sign-up lands on a quiet first quiz and logs its screens ${v.lang}-${v.dark ? "dark" : "light"}`, async ({ page, context }) => {
    await page.setViewportSize({ width: v.width, height: v.height });
    const errors = trackErrors(page);
    await prepare(context, page, v, { signedIn: false });
    const { tracked, counts } = await stubs(page, { createdAt: new Date().toISOString(), onboardingDone: false });
    await page.goto("/login?mode=register&intent=free&exam=kenntnispruefung&next=/", { waitUntil: "domcontentloaded" });
    await page.locator('input[autocomplete="given-name"]').fill("Fixture");
    await page.locator('input[autocomplete="family-name"]').fill("Tester");
    await page.locator('input[name="email"]').fill(E2E_EMAIL);
    await page.locator('input[autocomplete="new-password"]').fill("Throwaway-pass-1");
    await page.locator('form[action="/login"] button[type="submit"]').first().click();
    await page.waitForURL(/\/quiz/, { timeout: 30_000 });

    const firstAnswer = page.getByRole("button", { name: /Antwort A/ }).first();
    await expect(firstAnswer).toBeVisible({ timeout: 25_000 });
    // The armed record exists for this account and nothing opened over the question.
    expect(await page.evaluate((id) => localStorage.getItem(`medpruef_first_quiz:${id}`), USER_ID)).toContain("armedAt");
    await page.waitForTimeout(3000);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".mp-layer-dialog")).toHaveCount(0);
    await expect(page.locator("[data-email-confirm-line]")).toHaveCount(0);
    const hit = await firstAnswer.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!top && (el === top || el.contains(top));
    });
    expect(hit, "answer button is hit testable").toBe(true);
    await firstAnswer.click();
    await expect.poll(() => counts.answers, { timeout: 15_000 }).toBeGreaterThan(0);

    expect(errors, "console errors while on the quiz").toEqual([]);
    // Leave the quiz by a hard load so the pagehide flush carries quiz_leave.
    await page.goto("/pricing", { waitUntil: "domcontentloaded" });
    await expect.poll(() => tracked.filter((e) => e.type === "quiz_leave").length, { timeout: 15_000 }).toBe(1);
    const screens = tracked.filter((e) => e.type === "quiz_screen").map((e) => e.data.screen);
    expect(screens.slice(0, 2)).toEqual(["skeleton", "question"]);
    expect(tracked.find((e) => e.type === "quiz_leave")?.data.screen).toBe("question");
    expect(tracked.some((e) => e.type === "question_answer" || e.type === "quiz_start")).toBe(true);
    expect(counts.authPost).toBe(1);
    expect(counts.confirmPost, "no confirm POST during the first quiz").toBe(0);
  });
}

test("an account older than 14 days logs no quiz_screen and no quiz_leave", async ({ page, context }) => {
  const v = VARIANTS[1];
  await page.setViewportSize({ width: v.width, height: v.height });
  await prepare(context, page, v, { signedIn: true, tier: "free", onboarded: true });
  const old = new Date(Date.now() - 20 * 24 * 3600 * 1000).toISOString();
  await page.addInitScript((createdAt) => {
    const s = JSON.parse(localStorage.getItem("medpruef_session") || "{}");
    s.user.created_at = createdAt;
    localStorage.setItem("medpruef_session", JSON.stringify(s));
  }, old);
  const { tracked } = await stubs(page, { createdAt: old, onboardingDone: true });
  await page.goto("/quiz?examSource=kenntnispruefung&practiceMode=unseen", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: /Antwort A/ }).first()).toBeVisible({ timeout: 25_000 });
  await page.goto("/pricing", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  expect(tracked.some((e) => e.type === "quiz_start")).toBe(true);
  expect(tracked.filter((e) => e.type === "quiz_screen" || e.type === "quiz_leave")).toEqual([]);
});

test("after one answer a reload shows the resume card and its first screen is resume_offer", async ({ page, context }) => {
  const v = VARIANTS[1];
  await page.setViewportSize({ width: v.width, height: v.height });
  await prepare(context, page, v, { signedIn: true, tier: "free", onboarded: true });
  await page.addInitScript(() => {
    const s = JSON.parse(localStorage.getItem("medpruef_session") || "{}");
    s.user.created_at = new Date().toISOString();
    localStorage.setItem("medpruef_session", JSON.stringify(s));
  });
  const { tracked, counts } = await stubs(page, { createdAt: new Date().toISOString(), onboardingDone: true });
  await page.goto("/quiz?examSource=kenntnispruefung&practiceMode=unseen", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Antwort A/ }).first().click({ timeout: 25_000 });
  await expect.poll(() => counts.answers, { timeout: 15_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  await page.goto("/quiz?examSource=kenntnispruefung", { waitUntil: "domcontentloaded" });
  await expect(page.getByText(/Resume your session\?|Sitzung fortsetzen\?/)).toBeVisible({ timeout: 25_000 });
  // The first mount's quiz_leave (flushed by pagehide) closes that mount; what follows belongs to the reload.
  await expect.poll(() => tracked.some((e) => e.type === "quiz_leave"), { timeout: 15_000 }).toBe(true);
  const before = tracked.findIndex((e) => e.type === "quiz_leave") + 1;
  await expect.poll(() => tracked.slice(before).filter((e) => e.type === "quiz_screen").length, { timeout: 15_000 }).toBeGreaterThan(0);
  const order = tracked.slice(before).filter((e) => e.type === "quiz_screen").map((e) => e.data.screen);
  expect(order).toContain("resume_offer");
  expect(order).not.toContain("question");
});

async function homeWith(page: Page, context: Parameters<typeof prepare>[0], armedAgoMs: number | null, answeredTrail: boolean) {
  const v = VARIANTS[1];
  await page.setViewportSize({ width: v.width, height: v.height });
  await prepare(context, page, v, { signedIn: true, tier: "free", onboarded: false });
  await page.addInitScript(({ id, armedAgoMs, answeredTrail }) => {
    localStorage.removeItem("medpruef_onboarding");
    if (armedAgoMs !== null) localStorage.setItem(`medpruef_first_quiz:${id}`, JSON.stringify({ armedAt: Date.now() - armedAgoMs }));
    if (answeredTrail) {
      const scope = `medpruef-quiz-v4:${JSON.stringify([id, "kenntnispruefung", "unseen", 20, [], [], null, null, "", "", []])}`;
      localStorage.setItem(scope, JSON.stringify({ v: 4, savedAt: Date.now(), targetCount: 20, answered: [{ id: 91001, correct: true }] }));
    }
  }, { id: USER_ID, armedAgoMs, answeredTrail });
  await stubs(page, { createdAt: new Date().toISOString(), onboardingDone: false });
  await page.goto("/", { waitUntil: "domcontentloaded" });
}
const wizard = (page: Page) => page.locator(".fixed.inset-0.mp-layer-dialog");

test("Home: an arm record 90 s old shows onboarding as today", async ({ page, context }) => {
  await homeWith(page, context, 90_000, false);
  await expect(wizard(page)).toBeVisible({ timeout: 25_000 });
});

test("Home: an answered trail shows onboarding as today", async ({ page, context }) => {
  await homeWith(page, context, 10_000, true);
  await expect(wizard(page)).toBeVisible({ timeout: 25_000 });
});

test("Home: an arm record 10 s old holds the onboarding only when the build has the flag on", async ({ page, context }) => {
  await homeWith(page, context, 10_000, false);
  if (HOLD_ON) {
    await page.waitForTimeout(4000);
    await expect(wizard(page)).toHaveCount(0);
  } else {
    await expect(wizard(page)).toBeVisible({ timeout: 25_000 });
  }
});
