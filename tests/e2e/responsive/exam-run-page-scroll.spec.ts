import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { seedSession } from '../fixtures/session';

/**
 * a-thu-1231: while a run is open on /exam the page itself never scrolls (only the question and the
 * overview do); every other state of the page scrolls as before. Made-up data; every /api call is
 * answered here and every host except the local server is blocked from the first request.
 *   BASE_URL=http://127.0.0.1:3231 npx playwright test tests/e2e/responsive/exam-run-page-scroll.spec.ts --project=Desktop
 * EXAM_SCROLL_SHOTS=<folder> also writes one JPEG per size after the wheel test.
 */
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const account = '00000000-0000-4000-8000-000000000041';
const COUNT = 240;
const TOPICS = ['Innere Medizin', 'Chirurgie', 'Pädiatrie', 'Neurologie', 'Psychiatrie', 'Gynäkologie'];
const questions = Array.from({ length: COUNT }, (_, i) => ({
  id: 910000 + i, topic: TOPICS[Math.floor(i / (COUNT / TOPICS.length))],
  question: `Beispielfrage ${i + 1}. ${'Ein erfundener langer Fragentext ohne medizinischen Inhalt. '.repeat(i === 0 ? 45 : 1)}`,
  answer: 'Antwort A', explanation: 'Beispieltext.', difficulty: 1, n_correct: 1, exam_dates: [],
  options: ['A', 'B', 'C', 'D', 'E'].map((x, n) => ({ text: `Antwort ${x}`, correct: n === 0 })),
}));

const SIZES = [
  { width: 1024, height: 768 }, { width: 1280, height: 800 }, { width: 1440, height: 900 }, { width: 375, height: 812 },
];

test.use({ serviceWorkers: 'block', launchOptions: { args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost'] } });

async function setup(context: BrowserContext, page: Page, consent: 'declined' | 'open' = 'declined') {
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(BASE).origin) return route.abort('blockedbyclient');
    if (!url.pathname.startsWith('/api/')) return route.continue();
    let json: unknown = {};
    if (url.pathname === '/api/auth/me') json = { user: { id: account, tier: 'pro', role: 'user', first_name: 'Fixture', referrals_enabled: false } };
    if (url.pathname === '/api/user/exam-preference') json = { activeExam: 'kenntnispruefung' };
    if (url.pathname === '/api/questions') json = url.searchParams.get('countOnly') === '1' ? { count: COUNT } : questions;
    if (url.pathname === '/api/history/exams') json = route.request().method() === 'POST' ? { ok: true, attempt: { id: 'a', attempt_id: route.request().postDataJSON().attempt_id } } : { attempts: [], total: 0 };
    if (url.pathname === '/api/bookmarks') json = { ids: [] };
    if (url.pathname === '/api/user/topic-progress') json = [];
    if (url.pathname === '/api/announcements/state') json = { qsAnsweredTotal: 0, sessionCount: 1, orientationModalSeenAt: '2026-01-01', whatsNewSeenAt: '2026-01-01', feedbackSurveyShownAt: '2026-01-01' };
    return route.fulfill({ json });
  });
  await seedSession(page, { userId: account, tier: 'pro' });
  const saved = { v: 1, startedAt: Date.now(), durationS: 14_400, questions, answers: {}, flaggedIdxs: [], currentIdx: 0, selectedPart: 'custom', examSource: 'kenntnispruefung', attemptId: '00000000-0000-4000-8000-000000000042', savedAt: Date.now() };
  const prefs = { 'medpruef-lang': 'de', medpruef_theme: 'light', medpruef_exam_source: 'kenntnispruefung', medpruef_whats_new_seen: '2026-04-22', medpruef_survey_v1_completed: 'true', medpruef_orientation_modal_seen_v2: '1', ...(consent === 'declined' ? { medpruef_cookies: 'declined' } : {}) };
  // String init script, as in seedSession: a transpiled function does not parse in the page.
  await page.addInitScript({ content: `try {
    if (!sessionStorage.getItem("fixture-seeded")) {
      for (const [k, v] of Object.entries(${JSON.stringify(prefs)})) localStorage.setItem(k, v);
      localStorage.setItem("medpruef_exam_autosave:v1:${account}", ${JSON.stringify(JSON.stringify(saved))});
      sessionStorage.setItem("fixture-seeded", "1");
    }
  } catch (e) { /* storage unavailable */ }
  // The development badge of the local server is not part of the page.
  addEventListener("DOMContentLoaded", () => { const st = document.createElement("style"); st.textContent = "nextjs-portal{display:none!important}"; document.head.append(st); });` });
}
const resume = async (page: Page) => {
  await page.getByRole('button', { name: 'Laufende Prüfung fortsetzen' }).click();
  await expect(page.locator('.mp-exam-actions')).toBeVisible();
  await page.waitForTimeout(400);
};
const submit = async (page: Page, desktop: boolean) => {
  if (desktop) await page.locator('main aside').getByRole('button', { name: /^Abgeben/ }).click();
  else { await page.getByRole('button', { name: /Übersicht/ }).click(); await page.getByRole('dialog').getByRole('button', { name: /^Abgeben/ }).click(); }
  const confirm = page.getByRole('dialog').last().getByRole('button', { name: /bgeben/ }).last();
  await expect(confirm).toBeEnabled(); await confirm.click();
};
const read = (page: Page) => page.evaluate(() => {
  const bar = document.querySelector('.mp-exam-actions')?.getBoundingClientRect();
  return { page: document.documentElement.scrollHeight, window: innerHeight, y: Math.round(scrollY), barBottom: bar ? Math.round(bar.bottom) : null };
});
const wheel = async (page: Page, x: number, y: number) => {
  await page.mouse.move(x, y);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(60); }
  await page.waitForTimeout(250);
  return read(page);
};
const log = (size: { width: number; height: number }, what: string, value: unknown) => console.log(`${size.width}x${size.height} | ${what} | ${JSON.stringify(value)}`);

for (const size of SIZES) {
  test.describe(`${size.width}x${size.height}`, () => {
    const desktop = size.width >= 1024;
    test.use({ viewport: size, hasTouch: false, isMobile: false });

    test('the open run holds the page still, the inner lists scroll', async ({ context, page }) => {
      await setup(context, page); await page.goto('/exam'); await resume(page);
      const start = await read(page); log(size, 'run open', start);
      const header = await wheel(page, size.width * 0.4, 20); log(size, 'wheel over the header', header);
      if (process.env.EXAM_SCROLL_SHOTS) await page.screenshot({ path: `${process.env.EXAM_SCROLL_SHOTS}/run-${size.width}.jpg`, type: 'jpeg', quality: 60 });
      expect.soft(start.page, 'page height equals the window').toBe(size.height);
      expect.soft(header, 'wheel over the header').toEqual({ page: size.height, window: size.height, y: 0, barBottom: size.height });

      await page.evaluate(() => scrollTo(0, 0));
      const pane = page.locator('.mp-exam-pane');
      await wheel(page, size.width * (desktop ? 0.7 : 0.5), size.height * 0.5);
      expect.soft(await pane.evaluate((el) => el.scrollTop), 'the question scrolls').toBeGreaterThan(100);
      if (desktop) {
        await wheel(page, 120, size.height * 0.5);
        expect.soft(await page.locator('main aside').evaluate((el) => el.scrollTop), 'the overview scrolls').toBeGreaterThan(300);
      }
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('End'); await page.waitForTimeout(400);
      const end = await read(page); log(size, 'inner lists wheeled, then End key', end);
      expect.soft(end).toEqual({ page: size.height, window: size.height, y: 0, barBottom: size.height });

      // Tab from the last control of the run: focus never moves the page.
      await page.locator('.mp-exam-actions button').last().focus();
      for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
      expect.soft((await read(page)).y, 'keyboard focus keeps the page still').toBe(0);
    });

    test('a dialog opens and closes over the run', async ({ context, page }) => {
      await setup(context, page); await page.goto('/exam'); await resume(page);
      if (!desktop) {
        await page.getByRole('button', { name: /Übersicht/ }).click();
        const sheet = page.getByRole('dialog'); await expect(sheet).toBeVisible();
        await page.waitForTimeout(600);
        const box = await sheet.boundingBox(); log(size, 'overview sheet', box);
        expect.soft(Math.round(box!.y + box!.height), 'the sheet stands on the lower edge').toBe(size.height);
        await page.keyboard.press('Escape'); await expect(sheet).toHaveCount(0);
      }
      const leave = page.getByRole('button', { name: 'Prüfung verlassen' }).first();
      await leave.click(); await expect(page.getByRole('dialog')).toBeVisible();
      expect.soft((await read(page)).y).toBe(0);
      await page.locator('[data-dialog-safe]').click(); await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(leave).toBeFocused();
      expect.soft(await read(page)).toEqual({ page: size.height, window: size.height, y: 0, barBottom: size.height });
    });

    test('finishing, leaving and a reload give the page its scroll back', async ({ context, page }) => {
      await setup(context, page); await page.goto('/exam');
      const normal = async (what: string) => {
        await expect(page.locator('.mp-exam-actions')).toHaveCount(0); await page.waitForTimeout(400);
        const now = await wheel(page, size.width * 0.6, size.height * 0.5); log(size, what, now);
        expect.soft(now.page, what).toBeGreaterThan(size.height); expect.soft(now.y, what).toBeGreaterThan(0);
        await expect(page.locator('footer').last()).toBeVisible();
        await page.evaluate(() => scrollTo(0, 0));
      };
      await resume(page);
      page.on('dialog', (d) => void d.accept());
      await page.reload(); await expect(page.getByRole('button', { name: 'Laufende Prüfung fortsetzen' })).toBeVisible();
      await normal('after a reload');
      await resume(page);
      await page.getByRole('button', { name: 'Prüfung verlassen' }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'Prüfung verlassen' }).click();
      await normal('after leaving');
      await resume(page);
      await submit(page, desktop);
      await normal('results');
      if (process.env.EXAM_SCROLL_SHOTS) await page.screenshot({ path: `${process.env.EXAM_SCROLL_SHOTS}/results-${size.width}.jpg`, type: 'jpeg', quality: 60 });
    });

    test('a result that could not be saved scrolls too, also after a reload', async ({ context, page }) => {
      await setup(context, page);
      await context.route('**/api/history/exams', (route) => route.fulfill({ status: 500, json: { error: 'fixture-failure' } }));
      await page.goto('/exam'); await resume(page);
      await submit(page, desktop);
      page.on('dialog', (d) => void d.accept());
      for (const what of ['results, save failed', 'results, save failed, after a reload']) {
        await expect(page.getByText('Nicht gespeichert', { exact: true }).first()).toBeVisible();
        const now = await wheel(page, size.width * 0.6, size.height * 0.5); log(size, what, now);
        expect.soft(now.page, what).toBeGreaterThan(size.height); expect.soft(now.y, what).toBeGreaterThan(0);
        await page.reload();
      }
    });

    test('an open cookie choice', async ({ context, page }) => {
      await setup(context, page, 'open'); await page.goto('/exam'); await resume(page);
      const at = await page.evaluate(() => ({ pending: document.documentElement.classList.contains('mp-consent-pending'), consentTop: Math.round(document.querySelector('.mp-cookie-bar')?.getBoundingClientRect().top ?? -1), buttonsBottom: Math.max(...[...document.querySelectorAll('.mp-exam-actions button')].map((b) => Math.round(b.getBoundingClientRect().bottom))) }));
      if (process.env.EXAM_SCROLL_SHOTS) await page.screenshot({ path: `${process.env.EXAM_SCROLL_SHOTS}/cookie-${size.width}.jpg`, type: 'jpeg', quality: 60 });
      const now = await wheel(page, size.width * 0.4, 20); log(size, 'cookie choice open', { at, now });
      expect.soft(at.pending).toBe(true);
      expect.soft(at.buttonsBottom, 'every button of the action bar stands above the cookie bar').toBeLessThanOrEqual(at.consentTop);
      expect.soft({ page: now.page, y: now.y }).toEqual({ page: size.height, y: 0 });
    });
  });
}
