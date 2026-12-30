import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { USER_ID, assertStandIn, measure, prepare, tag, trackErrors, type Variant } from "./release-harness";

/**
 * a-optin-live-0102: the one question on Home about news by email, in a build
 * made with NEXT_PUBLIC_MARKETING_CONSENT_ENABLED=true and
 * NEXT_PUBLIC_FREE_WALL_UPGRADE=true (MARKETING_CONSENT_SMOKE=1). 375 and 1280,
 * DE and EN, light and dark. Synthetic answers and a local server only.
 */
test.use({ serviceWorkers: "block" });
test.skip(process.env.MARKETING_CONSENT_SMOKE !== "1", "needs a build with NEXT_PUBLIC_MARKETING_CONSENT_ENABLED=true");

const VARIANTS: Variant[] = [375, 1280].flatMap((width) =>
  (["de", "en"] as const).flatMap((lang) => [false, true].map((dark) => ({ width, height: width < 800 ? 812 : 900, lang, dark })))
);
const evidence = process.env.A35_EVIDENCE_DIR ?? "../../.artifacts/a35";
const COPY = {
  de: { title: "Neuigkeiten und Angebote per E-Mail erhalten", body: "Neue Funktionen, Lerntipps und Angebote von MedPrüf per E-Mail. Freiwillig und jederzeit abbestellbar.", yes: "Ja", no: "Nein, danke", close: "Schließen", on: "Ihre Zustimmung ist gespeichert. Wenn wir Neuigkeiten senden, gehen sie an release@example.invalid.", unconfirmed: "Ihre Zustimmung ist gespeichert. Neuigkeiten senden wir erst, wenn Ihre E-Mail-Adresse bestätigt ist.", off: "Sie erhalten keine E-Mails mit Neuigkeiten und Angeboten.", failed: "Nicht gespeichert." },
  en: { title: "Get news and offers by email", body: "New features, study tips and offers from MedPrüf by email. Optional, unsubscribe any time.", yes: "Yes", no: "No, thanks", close: "Close", on: "Your consent is saved. When we send news, it goes to release@example.invalid.", unconfirmed: "Your consent is saved. We send news only once your email address is confirmed.", off: "You get no emails with news and offers.", failed: "Not saved." },
};
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

interface World { answered?: number; addressProven?: boolean; tier?: "free" | "pro"; wall?: boolean; trialEndsAt?: string; saveFails?: number; path?: string }
interface Seen { asks: number; posts: string[]; patches: unknown[]; errors: string[] }

/** Home with a real study snapshot, and an ask route that remembers what was answered. */
async function home(context: BrowserContext, page: Page, v: Variant, w: World = {}): Promise<Seen> {
  await page.setViewportSize({ width: v.width, height: v.height });
  const seen: Seen = { asks: 0, posts: [], patches: [], errors: trackErrors(page) };
  const tier = w.tier ?? "pro";
  let over = false;
  let fails = w.saveFails ?? 0;
  await prepare(context, page, v, { signedIn: true, tier });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Vienna" }).format(new Date());
  await page.route("**/api/auth/me**", (r) => r.fulfill(json({
    user: { id: USER_ID, first_name: "Fixture", tier, tier_expires_at: tier === "pro" ? "2027-12-31T00:00:00Z" : null, role: "user", referrals_enabled: false, active_exam: "kenntnispruefung", email: "release@example.invalid", ...(w.trialEndsAt ? { reverse_trial: { ends_at: w.trialEndsAt } } : {}) },
    study: { day: today, streak: 2, answersToday: 5, dailyGoal: 20, activeDays7: 3, totalAnswered: w.answered ?? 40, lastStudyDate: today, daysSinceStudy: 0, phase: "active", activeExam: "kenntnispruefung", examDate: null, hitRate: 70 },
  })));
  if (w.wall) await page.route("**/api/user/topic-progress**", (r) => r.fulfill(json([
    { topic: "Neurologie", total: 420, answered: 24, accuracy: 71, freeLeft: 0, freeTotal: 20 },
    { topic: "Kardiologie", total: 380, answered: 16, accuracy: 69, freeLeft: 0, freeTotal: 20 },
  ])));
  await page.route("**/api/user/marketing-consent/ask", async (r) => {
    if (r.request().method() === "GET") { seen.asks++; return r.fulfill(json(over ? { ask: false } : { ask: true, addressProven: w.addressProven !== false })); }
    const { action } = JSON.parse(r.request().postData() ?? "{}") as { action: string };
    seen.posts.push(action);
    if (action === "closed") over = true;
    return r.fulfill(json({ ask: action === "shown" && !over }));
  });
  await page.route("**/api/user/marketing-consent", async (r) => {
    const body = JSON.parse(r.request().postData() ?? "{}") as { optIn: boolean };
    seen.patches.push(body);
    if (fails-- > 0) return r.fulfill(json({ error: "synthetic" }, 503));
    over = true;
    return r.fulfill(json({ available: true, canOptIn: true, optIn: body.optIn, consentAt: "2027-01-04T10:00:00Z", changed: true }));
  });
  await page.goto(w.path ?? "/", { waitUntil: "domcontentloaded" });
  return seen;
}
const card = (page: Page) => page.getByTestId("home-news-consent");
async function noOverflow(page: Page) {
  const m = await measure(page);
  expect(m.scrollWidth, `no horizontal overflow: ${m.offenders.join(", ")}`).toBeLessThanOrEqual(m.innerWidth);
}
/** Home is drawn and the queue had time to grant a card (settle time 1.5 s). */
async function settled(page: Page) {
  await page.getByRole("heading").first().waitFor({ state: "visible", timeout: 25_000 });
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  await page.waitForTimeout(3_000);
}

test.beforeAll(async ({ request }) => { await assertStandIn(request); });
test.describe.configure({ mode: "parallel" });

for (const v of VARIANTS) {
  const c = COPY[v.lang];
  test(`yes: approved text, two equal buttons, stored with its place, then gone (${tag(v)})`, async ({ page, context }) => {
    const seen = await home(context, page, v);
    await expect(card(page)).toBeVisible({ timeout: 25_000 });
    expect(seen.posts, "the showing is stored before the card renders").toEqual(["shown"]);
    await expect(card(page).getByRole("heading")).toHaveText(c.title);
    await expect(card(page)).toContainText(c.body);
    const yes = card(page).getByRole("button", { name: c.yes, exact: true });
    const no = card(page).getByRole("button", { name: c.no, exact: true });
    const [a, b] = [await yes.boundingBox(), await no.boundingBox()];
    expect(Math.abs(a!.width - b!.width)).toBeLessThanOrEqual(1);
    expect([a!.height, a!.y]).toEqual([b!.height, b!.y]);
    expect(a!.height).toBeGreaterThanOrEqual(44);
    const look = (l: typeof yes) => l.evaluate((el) => { const s = getComputedStyle(el); return [s.backgroundColor, s.color, s.borderColor, s.fontWeight, s.fontSize].join("|"); });
    expect(await look(yes)).toBe(await look(no));
    expect(await page.evaluate(() => document.activeElement?.closest("[data-testid=home-news-consent]") === null), "nothing in the card is focused by itself").toBe(true);
    await noOverflow(page);
    await card(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${evidence}/consent-home-${tag(v)}.png` });

    await yes.click();
    await expect(page.getByTestId("home-news-consent-answer")).toHaveText(c.on);
    expect(seen.patches).toEqual([{ optIn: true, source: "home" }]);
    await expect(card(page).getByRole("button")).toHaveCount(0);
    await noOverflow(page);
    await page.screenshot({ path: `${evidence}/consent-home-yes-${tag(v)}.png` });
    await page.reload({ waitUntil: "domcontentloaded" });
    await settled(page);
    await expect(card(page)).toHaveCount(0);
    expect(seen.errors).toEqual([]);
  });

  test(`no thanks: stored as a no, then gone (${tag(v)})`, async ({ page, context }) => {
    const seen = await home(context, page, v);
    await card(page).getByRole("button", { name: c.no, exact: true }).click({ timeout: 25_000 });
    await expect(page.getByTestId("home-news-consent-answer")).toContainText(c.off);
    await expect(card(page).getByRole("heading"), "the question is gone, the topic stays").toHaveText(v.lang === "de" ? "Neuigkeiten per E-Mail" : "News by email");
    await page.screenshot({ path: `${evidence}/consent-home-no-${tag(v)}.png` });
    expect(seen.patches).toEqual([{ optIn: false, source: "home" }]);
    await page.reload({ waitUntil: "domcontentloaded" });
    await settled(page);
    await expect(card(page)).toHaveCount(0);
    expect(seen.errors).toEqual([]);
  });

  test(`close: no answer, stored, and quiet on this device (${tag(v)})`, async ({ page, context }) => {
    const seen = await home(context, page, v);
    await card(page).getByRole("button", { name: c.close, exact: true }).click({ timeout: 25_000 });
    await expect(card(page)).toHaveCount(0);
    await expect.poll(() => seen.posts).toEqual(["shown", "closed"]);
    expect(seen.patches).toEqual([]);
    const asks = seen.asks;
    await page.reload({ waitUntil: "domcontentloaded" });
    await settled(page);
    await expect(card(page)).toHaveCount(0);
    expect(seen.asks, "not even asked again").toBe(asks);
    expect(seen.errors).toEqual([]);
  });
}

const PHONE: Variant = { width: 375, height: 812, lang: "de", dark: false };
test("an unconfirmed address is told what is still missing", async ({ page, context }) => {
  await home(context, page, PHONE, { addressProven: false });
  await card(page).getByTestId("home-news-consent-yes").click({ timeout: 25_000 });
  await expect(page.getByTestId("home-news-consent-answer")).toHaveText(COPY.de.unconfirmed);
});
test("a failed save says so and keeps both buttons", async ({ page, context }) => {
  const seen = await home(context, page, PHONE, { saveFails: 1 });
  await card(page).getByTestId("home-news-consent-no").click({ timeout: 25_000 });
  await expect(page.getByTestId("home-news-consent-failed")).toContainText(COPY.de.failed);
  await card(page).getByTestId("home-news-consent-no").click();
  await expect(page.getByTestId("home-news-consent-answer")).toContainText(COPY.de.off);
  expect(seen.patches).toHaveLength(2);
});

test.describe("stays away", () => {
  test("under 10 answers: not even asked", async ({ page, context }) => {
    const seen = await home(context, page, PHONE, { answered: 9 });
    await settled(page);
    await expect(card(page)).toHaveCount(0);
    expect(seen.asks).toBe(0);
  });
  test("beside the paywall card", async ({ page, context }) => {
    const seen = await home(context, page, PHONE, { tier: "free", wall: true });
    await expect(page.getByTestId("home-free-wall")).toBeVisible({ timeout: 25_000 });
    await settled(page);
    await expect(card(page)).toHaveCount(0);
    expect(seen.posts).toEqual([]);
  });
  test("while an exam is running on this device", async ({ page, context }) => {
    await page.addInitScript((id) => localStorage.setItem(`medpruef_exam_autosave:v1:${id}`, JSON.stringify({ v: 1, startedAt: Date.now(), questions: [{ id: 1, topic: "Neurologie", question: "x", answer: "a", explanation: "", difficulty: 1, exam_dates: [] }], answers: {}, flaggedIdxs: [], currentIdx: 0, selectedPart: "all", examSource: "kenntnispruefung", savedAt: Date.now() })), USER_ID);
    const seen = await home(context, page, PHONE);
    await settled(page);
    await expect(card(page)).toHaveCount(0);
    expect(seen.posts).toEqual([]);
  });
  test("beside the trial line that leads to the plans", async ({ page, context }) => {
    const seen = await home(context, page, PHONE, { trialEndsAt: new Date(Date.now() + 40 * 3_600_000).toISOString() });
    await expect(page.locator("[data-reverse-trial-banner]")).toBeVisible({ timeout: 25_000 });
    await settled(page);
    await expect(card(page)).toHaveCount(0);
    expect(seen.posts).toEqual([]);
  });
  for (const path of ["/quiz", "/exam", "/flashcards"]) test(`during practice on ${path}`, async ({ page, context }) => {
    const seen = await home(context, page, PHONE, { path });
    await settled(page);
    await expect(card(page)).toHaveCount(0);
    expect(seen.asks).toBe(0);
  });
});
