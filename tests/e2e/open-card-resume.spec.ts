/**
 * a-open-card-resume: Pharmakologie continues where the learner stopped. Stubbed APIs only
 * (setup copied from explain-button.spec.ts): every outside host is aborted before the first
 * request, nothing reaches production or Supabase. The stub keeps the saved grades the way the
 * database does (tests/unit/a-open-card-resume/schema.test.ts proves the real saving).
 * Needs the app on BASE_URL (npm run dev). OPEN_CARD_SHOTS=<dir> also writes the JPEG renders.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { t } from "../../src/lib/i18n";
import { seedSession } from "./fixtures/session";

test.use({ browserName: "chromium", serviceWorkers: "block", video: "off" });
test.describe.configure({ timeout: 240_000 });
const USER = "00000000-0000-4000-8000-0000000c4e5d";
const SHOTS = process.env.OPEN_CARD_SHOTS;
const TOPIC = "Pharmakologie";
const CARDS = [1, 2, 3, 4, 5].map((n) => ({
  id: 900000 + n, topic: TOPIC, exam_type: "pharma", question: `Testkarte ${n}: Welche Angabe gehört zu Beispiel ${n}?`,
  answer: `Beispielantwort ${n}`, explanation: "", exam_dates: [], tags: [], difficulty: 2,
  choices: null, distractors: [], options: null, n_correct: 0,
}));
const TXT = {
  de: {
    show: "Antwort anzeigen", known: "Gewusst", unknown: "Nicht gewusst", saved: "Gespeichert.",
    pending: "Noch nicht gespeichert. Erst mit „Gewusst“ oder „Nicht gewusst“ merkt sich die App diese Karte.",
    today: "Antwort angesehen. Kein Versuch gewertet.",
    free: "Jede bewertete Karte zählt einmal zu Ihren 150 kostenlosen Fragen.",
    signIn: "Anmelden",
  },
  en: {
    show: "Show Answer", known: "I knew it", unknown: "I did not know it", saved: "Saved.",
    pending: 'Not saved yet. The app remembers this card once you tap "I knew it" or "I did not know it".',
    today: "Answer revealed. Not scored as an attempt.",
    free: "Each card you rate counts once toward your 150 free questions.",
    signIn: "Sign in",
  },
} as const;
type Lang = keyof typeof TXT;

interface Post { questionId: number; userAnswer: string; isCorrect: boolean; requestId: string }
/** Lives outside the browser context, like the server. */
interface Store { saved: Set<number>; posts: Post[] }
const newStore = (): Store => ({ saved: new Set(), posts: [] });
interface Opts { beforeAnswer?: Promise<void>; lang?: Lang; dark?: boolean; flag?: boolean; tier?: "pro" | "free"; /** A test may change the status while the page is open. */ answer?: { status: number }; answerDelayMs?: number }

async function open(browser: Browser, store: Store, o: Opts = {}): Promise<Page> {
  const { lang = "de", dark = false, flag = true, tier = "pro", answer = { status: 200 }, answerDelayMs = 0 } = o;
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: dark ? "dark" : "light", serviceWorkers: "block", locale: lang === "de" ? "de-DE" : "en-US" });
  await context.route("**/*", (route) => (["localhost", "127.0.0.1"].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort()));
  const page = await context.newPage();
  await seedSession(page, { userId: USER, tier });
  const seed = {
    "medpruef-lang": lang, medpruef_theme: dark ? "dark" : "light",
    medpruef_onboarding: JSON.stringify({ completedAt: "2026-10-01" }), medpruef_cookies: "declined",
    medpruef_exam_source: "pharma", medpruef_whats_new_seen: "2026-04-22",
    medpruef_survey_v1_completed: "true", medpruef_orientation_modal_seen_v2: "1",
  };
  await page.addInitScript({ content: `for (const [k, v] of Object.entries(${JSON.stringify(seed)})) localStorage.setItem(k, v);` });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/api/track") return route.fulfill({ json: { ok: true } });
    if (path === "/api/answer") {
      const body = route.request().postDataJSON() as Post;
      store.posts.push(body);
      if (o.beforeAnswer) await o.beforeAnswer;
      if (answerDelayMs) await new Promise((r) => setTimeout(r, answerDelayMs));
      if (answer.status !== 200) return route.fulfill({ status: answer.status, json: { error: "stub" } });
      store.saved.add(body.questionId);
      return route.fulfill({ json: { saved: true, xp: 2 } });
    }
    if (path === "/api/questions" && route.request().method() === "POST") return route.fulfill({ json: [{ topic: TOPIC, count: CARDS.length }] });
    if (path === "/api/questions" && route.request().method() === "GET") {
      const linked = url.searchParams.get("ids");
      if (linked) return route.fulfill({ json: CARDS.filter((c) => String(c.id) === linked) });
      if (url.searchParams.get("countOnly")) return route.fulfill({ json: { count: CARDS.length } });
      const exclude = new Set((url.searchParams.get("excludeIds") ?? "").split(",").filter(Boolean).map(Number));
      const next = CARDS.find((c) => !store.saved.has(c.id) && !exclude.has(c.id));
      return route.fulfill({ json: next ? [next] : [] });
    }
    if (path === "/api/user/topic-progress") return route.fulfill({ json: [{ topic: TOPIC, total: CARDS.length, answered: store.saved.size, accuracy: null }] });
    let json: unknown = {};
    if (path === "/api/auth/me") json = { user: { id: USER, first_name: "Fixture", tier, tier_expires_at: null, role: "user", open_answer_self_grade: flag } };
    if (path === "/api/user/exam-preference") json = { activeExam: "pharma", examDate: null };
    if (path === "/api/user/onboarding-state") json = { completed_at: "2026-10-01T00:00:00Z", skipped_at: null };
    if (path === "/api/announcements/state") json = { qsAnsweredTotal: 0, sessionCount: 1, orientationModalSeenAt: "2026-01-01", whatsNewSeenAt: "2026-01-01", feedbackSurveyShownAt: "2026-01-01" };
    if (path === "/api/stats") json = { gamification: { total_questions_answered: 0, total_correct: 0, total_xp: 0, current_streak: 0 } };
    return route.fulfill({ json });
  });
  return page;
}

const subject = (page: Page) => page.locator(`a[href*="/quiz"][href*="topic=${TOPIC}"]`).first();
async function openSubject(page: Page) {
  await page.goto("/curriculum", { waitUntil: "domcontentloaded", timeout: 180_000 });
  await subject(page).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/quiz\?/, { timeout: 120_000 });
}
const expectCard = (page: Page, n: number) => expect(page.locator("[data-question-text]")).toContainText(`Testkarte ${n}:`, { timeout: 60_000 });
const reveal = (page: Page, lang: Lang) => page.getByRole("button", { name: TXT[lang].show, exact: true }).click();
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const next = (page: Page) => page.getByRole("button", { name: /^(Nächste Frage|Next question)$/i }).first().click();
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.locator("[data-question-text]").evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 140));
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 70 });
}

test("walk 1: grade 3 cards, come back in a new browser session through the subject list, card 4 appears", async ({ browser }) => {
  const store = newStore();
  const first = await open(browser, store);
  await openSubject(first);
  for (const [n, name] of [[1, TXT.de.known], [2, TXT.de.unknown], [3, TXT.de.known]] as const) {
    await expectCard(first, n);
    await reveal(first, "de");
    await button(first, name).click();
    await expect(first.getByText(TXT.de.saved, { exact: true })).toBeVisible();
    if (n < 3) await next(first);
  }
  expect(store.posts.map((p) => p.userAnswer)).toEqual(["self:known", "self:unknown", "self:known"]);
  await first.context().close();

  const second = await open(browser, store);
  await second.goto("/curriculum", { waitUntil: "domcontentloaded" });
  await expect(second.locator("body")).toContainText(/3\s*(von|\/)\s*5/, { timeout: 60_000 });
  await subject(second).click();
  await expectCard(second, 4);
  await second.context().close();
});

for (const lang of ["de", "en"] as const) for (const dark of [false, true]) {
  const tag = `${lang}-${dark ? "dark" : "light"}`;
  const L = TXT[lang];

  test(`walk 2: a reveal without a tap sends nothing and the card comes back ${tag}`, async ({ browser }) => {
    const store = newStore();
    const page = await open(browser, store, { lang, dark });
    await openSubject(page);
    await expectCard(page, 1);
    await reveal(page, lang);
    await expect(page.getByText(L.pending, { exact: true })).toBeVisible();
    await expect(page.getByText(L.today, { exact: true })).toHaveCount(0);
    await expect(page.locator("[data-self-grade-free-note]")).toHaveCount(0); // Pro never sees the free line
    for (const name of [L.known, L.unknown]) expect((await button(page, name).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await noOverflow(page)).toBe(true);
    await shot(page, `card-before-tap-375-${tag}`);
    await next(page);
    await expectCard(page, 2);
    expect(store.posts).toHaveLength(0);
    await page.context().close();

    const back = await open(browser, store, { lang, dark });
    await openSubject(back);
    await expectCard(back, 1);
    await back.context().close();
  });

  test(`walk 3: one tap sends exactly one grade and the strip goes away ${tag}`, async ({ browser }) => {
    const store = newStore();
    const page = await open(browser, store, { lang, dark });
    await openSubject(page);
    await expectCard(page, 1);
    await reveal(page, lang);
    await button(page, L.known).click();
    await expect(page.getByText(L.saved, { exact: true })).toBeVisible();
    await expect(page.getByText(L.pending, { exact: true })).toHaveCount(0);
    await expect(page.getByText(L.today, { exact: true })).toHaveCount(0);
    expect(store.posts).toHaveLength(1);
    expect(store.posts[0]).toMatchObject({ questionId: 900001, userAnswer: "self:known", isCorrect: true });
    expect(await noOverflow(page)).toBe(true);
    await shot(page, `card-after-tap-375-${tag}`);
    // The other button, on the next card.
    await next(page);
    await expectCard(page, 2);
    await reveal(page, lang);
    await button(page, L.unknown).click();
    await expect(page.getByText(L.saved, { exact: true })).toBeVisible();
    expect(store.posts).toHaveLength(2);
    expect(store.posts[1]).toMatchObject({ questionId: 900002, userAnswer: "self:unknown", isCorrect: false });
    await page.context().close();
  });

  test(`free learner: the card says before the tap that it counts toward the free questions ${tag}`, async ({ browser }) => {
    const store = newStore();
    const page = await open(browser, store, { lang, dark, tier: "free" });
    await openSubject(page);
    await expectCard(page, 1);
    await reveal(page, lang);
    await expect(page.locator("[data-self-grade-free-note]")).toHaveText(L.free);
    await expect(page.locator("[data-self-grade-free-note]")).toBeVisible();
    expect(store.posts).toHaveLength(0);
    expect(await noOverflow(page)).toBe(true);
    if (dark === (lang === "en")) await shot(page, `card-free-before-tap-375-${tag}`);
    await button(page, L.known).click();
    await expect(page.getByText(L.saved, { exact: true })).toBeVisible();
    await expect(page.locator("[data-self-grade-free-note]")).toHaveCount(0);
    expect(store.posts).toHaveLength(1);
    await page.context().close();
  });
}

for (const tier of ["pro", "free"] as const) test(`walk 4: flag off, the card is as today for a ${tier} learner`, async ({ browser }) => {
  const store = newStore();
  const page = await open(browser, store, { flag: false, tier });
  await openSubject(page);
  await expectCard(page, 1);
  await reveal(page, "de");
  await expect(page.getByText(TXT.de.today, { exact: true })).toBeVisible();
  await expect(page.locator("[data-open-answer-self-grade]")).toHaveCount(0);
  await expect(page.locator("[data-self-grade-free-note]")).toHaveCount(0);
  await expect(page.getByText(TXT.de.pending, { exact: true })).toHaveCount(0);
  expect(store.posts).toHaveLength(0);
  await page.context().close();
});

/** The tab "Üben": the builder, which starts on "Alle Fragen", so not in unseen mode. */
async function startFromBuilder(page: Page, lang: Lang) {
  await page.goto("/quiz?setup=1", { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.getByRole("button", { name: new RegExp(`^${TOPIC}`) }).click({ timeout: 60_000 });
  await page.getByRole("button", { name: lang === "de" ? /^Test starten/ : /^Start test/ }).click();
}

for (const [lang, dark] of [["de", false], ["en", true]] as const) test(`free learner from the Üben builder: the free line is there before the tap ${lang}`, async ({ browser }) => {
  const store = newStore();
  const page = await open(browser, store, { lang, dark, tier: "free" });
  const modes: Array<string | null> = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname === "/api/questions" && r.method() === "GET" && !u.searchParams.get("countOnly")) modes.push(u.searchParams.get("practiceMode")); });
  await startFromBuilder(page, lang);
  await expectCard(page, 1);
  expect(modes.length).toBeGreaterThan(0);
  expect(modes).not.toContain("unseen");
  await reveal(page, lang);
  await expect(page.locator("[data-self-grade-free-note]")).toHaveText(TXT[lang].free);
  await expect(page.locator("[data-self-grade-free-note]")).toBeVisible();
  expect(store.posts).toHaveLength(0);
  expect(await noOverflow(page)).toBe(true);
  await shot(page, `card-free-from-ueben-375-${lang}-${dark ? "dark" : "light"}`);
  await button(page, TXT[lang].unknown).click();
  await expect(page.getByText(TXT[lang].saved, { exact: true })).toBeVisible();
  await expect(page.locator("[data-self-grade-free-note]")).toHaveCount(0);
  expect(store.posts).toHaveLength(1);
  await page.context().close();
});

for (const lang of ["de", "en"] as const) test(`free learner on a linked card graded before: the free line is there ${lang}`, async ({ browser }) => {
  const store = newStore();
  store.saved.add(900003);
  const page = await open(browser, store, { lang, tier: "free" });
  await page.goto("/quiz?examSource=pharma&questionId=900003", { waitUntil: "domcontentloaded", timeout: 180_000 });
  await expectCard(page, 3);
  await reveal(page, lang);
  await expect(page.locator("[data-self-grade-free-note]")).toHaveText(TXT[lang].free);
  expect(store.posts).toHaveLength(0);
  await page.context().close();
});

test("Pro learner from the Üben builder and on a linked card: no free line", async ({ browser }) => {
  const page = await open(browser, newStore());
  await startFromBuilder(page, "de");
  await expectCard(page, 1);
  await reveal(page, "de");
  await expect(button(page, TXT.de.known)).toBeVisible();
  await expect(page.locator("[data-self-grade-free-note]")).toHaveCount(0);
  await page.goto("/quiz?examSource=pharma&questionId=900003", { waitUntil: "domcontentloaded" });
  await expectCard(page, 3);
  await reveal(page, "de");
  await expect(button(page, TXT.de.known)).toBeVisible();
  await expect(page.locator("[data-self-grade-free-note]")).toHaveCount(0);
  await page.context().close();
});

for (const lang of ["de", "en"] as const) test(`an expired sign-in keeps the grade on the device and asks for the sign-in ${lang}`, async ({ browser }) => {
  const store = newStore();
  const answer = { status: 401 };
  const page = await open(browser, store, { lang, answer });
  const signIn = page.locator('a[href="/login?next=/quiz"]');
  await openSubject(page);
  await expectCard(page, 1);
  await reveal(page, lang);
  await button(page, TXT[lang].known).click();
  await expect(signIn.first()).toBeVisible();
  expect(store.posts).toHaveLength(1);
  // The next card was not tapped yet: it must not claim to be on the device already.
  await next(page);
  await expectCard(page, 2);
  await reveal(page, lang);
  await expect(page.getByText(TXT[lang].pending, { exact: true })).toBeVisible();
  await expect(signIn).toHaveCount(0);
  // The sign-in works again: card 2 is saved, so its strip no longer says it waits for one.
  answer.status = 200;
  await button(page, TXT[lang].known).click();
  await expect(page.getByText(TXT[lang].saved, { exact: true })).toBeVisible();
  await expect(signIn).toHaveCount(0);
  await expect(page.getByText(t("practice_auth_queued", lang), { exact: true })).toHaveCount(0);
  await page.context().close();
});

test("a late 401 of card 1 does not ask for the sign-in on the untapped card 2", async ({ browser }) => {
  const page = await open(browser, newStore(), { answer: { status: 401 }, answerDelayMs: 5_000 });
  await openSubject(page);
  await expectCard(page, 1);
  await reveal(page, "de");
  const late = page.waitForResponse("**/api/answer");
  await button(page, TXT.de.known).click();
  await next(page);
  await expectCard(page, 2);
  await reveal(page, "de");
  await late;
  await page.waitForTimeout(1_000);
  await expect(page.getByText(TXT.de.pending, { exact: true })).toBeVisible();
  await expect(page.locator('a[href="/login?next=/quiz"]')).toHaveCount(0);
  await page.context().close();
});

test("a late failed save of card 1 does not mark the untapped card 2 as saved", async ({ browser }) => {
  const page = await open(browser, newStore(), { answer: { status: 503 }, answerDelayMs: 5_000 });
  await openSubject(page);
  await expectCard(page, 1);
  await reveal(page, "de");
  const late = page.waitForResponse("**/api/answer");
  await button(page, TXT.de.known).click();
  await next(page);
  await expectCard(page, 2);
  await reveal(page, "de");
  await late;
  await page.waitForTimeout(1_000);
  await expect(page.getByText(TXT.de.pending, { exact: true })).toBeVisible();
  await expect(button(page, TXT.de.known)).toBeVisible();
  await page.context().close();
});

// Deterministic delayed-success cases. The existing delayed 401/503 cases
// cannot demonstrate that an accepted write belongs to the original card.
for (const lang of ["de", "en"] as const) for (const change of ["next", "restart"] as const) {
  test(`a late successful grade belongs only to its original card and round: ${change} ${lang}`, async ({ browser }) => {
    let complete!: () => void;
    const blocked = new Promise<void>((resolve) => { complete = resolve; });
    const store = newStore();
    const page = await open(browser, store, { lang, dark: lang === "en", beforeAnswer: blocked });
    const L = TXT[lang];
    try {
      await startFromBuilder(page, lang);
      await expectCard(page, 1);
      await reveal(page, lang);
      const accepted = page.waitForResponse("**/api/answer");
      await button(page, L.known).click();
      await expect.poll(() => store.posts.length).toBe(1);
      expect(store.saved.size).toBe(0);
      if (change === "restart") {
        await button(page, lang === "de" ? "Quiz verlassen" : "Leave quiz").click();
        await page.getByRole("button", { name: lang === "de" ? /^Test starten/ : /^Start test/ }).click();
        // The first card is still in flight, so the new round can start on the same ID.
        await expectCard(page, 1);
      } else {
        await next(page);
        await expectCard(page, 2);
      }
      await reveal(page, lang);
      await expect(page.getByText(L.pending, { exact: true })).toBeVisible();
      complete();
      expect((await accepted).status()).toBe(200);
      await expect.poll(() => store.saved.size).toBe(1);
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      await expect(page.getByText(L.pending, { exact: true })).toBeVisible();
      await expect(page.getByText(L.saved, { exact: true })).toHaveCount(0);
      await expect(button(page, L.known)).toBeEnabled();
      expect(await noOverflow(page)).toBe(true);
      await shot(page, `card-delayed-${change}-375-${lang}`);
      expect(store.posts).toHaveLength(1);
      expect(store.posts[0]).toMatchObject({ questionId: 900001, userAnswer: "self:known", isCorrect: true });
      expect(store.posts[0].requestId).toBeTruthy();
      expect([...store.saved]).toEqual([900001]);
    } finally {
      complete();
      await page.context().close();
    }
  });
}
