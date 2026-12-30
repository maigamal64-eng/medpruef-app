import { expect, test, type Page } from "@playwright/test";
import { assertStandIn, measure, prepare, tag, trackErrors, type Variant } from "./release-harness";

/**
 * a-intercom-marketing-consent: the unticked register checkbox, the Settings
 * switch and the privacy text in a build made with
 * NEXT_PUBLIC_MARKETING_CONSENT_ENABLED=true (MARKETING_CONSENT_SMOKE=1).
 * 375 and 1280, DE and EN, light and dark; stand-in and synthetic APIs only.
 */
test.use({ serviceWorkers: "block" });
test.skip(process.env.MARKETING_CONSENT_SMOKE !== "1", "needs a build with NEXT_PUBLIC_MARKETING_CONSENT_ENABLED=true");

const VARIANTS: Variant[] = [375, 1280].flatMap((width) =>
  (["de", "en"] as const).flatMap((lang) => [false, true].map((dark) => ({ width, height: width < 800 ? 812 : 900, lang, dark })))
);
const evidence = process.env.A35_EVIDENCE_DIR ?? "../../.artifacts/a35";
const COPY = {
  de: { box: "E-Mails mit Neuigkeiten, Lerntipps und Angeboten von MedPrüf erhalten", saved: "Gespeichert. Sie haben E-Mails mit Neuigkeiten und Angeboten zugestimmt.", privacy: "Diese E-Mails versenden wir über Intercom, Inc., USA, oder über Zoho Mail." },
  en: { box: "Get emails with MedPrüf news, study tips and offers", saved: "Saved. You agreed to emails with news and offers.", privacy: "We send these emails through Intercom, Inc., USA, or Zoho Mail." },
};

/** a-optin-live-0102: Settings never promises mail that will not come. */
test("settings names an address that stays blocked", async ({ page, context }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await prepare(context, page, VARIANTS[0], { signedIn: true });
  await page.route("**/api/user/marketing-consent", (r) => r.fulfill(json({ available: true, canOptIn: true, consentAt: null, hasEmail: true, optIn: true, addressProven: true, blocked: true })));
  await page.goto("/settings", { waitUntil: "domcontentloaded" });
  const status = page.getByTestId("marketing-consent-status");
  await expect(status).toContainText("noch auf unserer Sperrliste", { timeout: 25_000 });
  await expect(status).not.toContainText("release@example.invalid");
  await noOverflow(page);
});

/** a-optin-live-0102, ruling of 30 Dec: the study reminder has its own consent, so the switch for news never moves it. */
const REMINDER = {
  de: { newsOff: "Sie erhalten keine E-Mails mit Neuigkeiten und Angeboten.", on: (h: string) => `Eingeschaltet: E-Mail, täglich um ${h}.`, off: "Ausgeschaltet.", pending: "Bitte bestätigen Sie den Link in Ihrem Postfach.", held: "An Ihre E-Mail-Adresse senden wir derzeit keine Erinnerungen", toggle: "Lernerinnerungen senden" },
  en: { newsOff: "You get no emails with news and offers.", on: (h: string) => `On: Email, daily at ${h}.`, off: "Off.", pending: "Please confirm the link in your inbox.", held: "We are not sending reminders to your email address at the moment", toggle: "Send study reminders" },
};
for (const v of VARIANTS) {
  test(`the study reminder does not follow the news switch (${tag(v)})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: v.width, height: v.height }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors = trackErrors(page);
    await prepare(context, page, v, { signedIn: true });
    let optIn = false;
    let reminder = { enabled: true, opt_in: true, channel: "email", hour: 20, confirmation_pending: false, email_available: true, telegram_available: false, telegram_handle: null, last_sent: null, mail_held: false };
    const posts: unknown[] = [];
    await page.route("**/api/user/marketing-consent", (r) => {
      if (r.request().method() === "PATCH") optIn = (JSON.parse(r.request().postData() ?? "{}") as { optIn: boolean }).optIn;
      return r.fulfill(json({ available: true, canOptIn: true, optIn, consentAt: "2027-01-04T10:00:00Z", hasEmail: true, addressProven: true, blocked: false }));
    });
    await page.route("**/api/nudge", (r) => {
      if (r.request().method() !== "POST") return r.fulfill(json(reminder));
      const body = JSON.parse(r.request().postData() ?? "{}") as { opt_in: boolean; hour: number };
      posts.push(body);
      // As the route answers: an hour change stays on, a new opt-in waits for the link in the mail.
      const on = body.opt_in && reminder.opt_in;
      reminder = { ...reminder, opt_in: on, hour: body.hour, confirmation_pending: body.opt_in && !on };
      return r.fulfill(json({ ok: true, opt_in: on, channel: "email", hour: body.hour, ...(reminder.confirmation_pending ? { confirmation_pending: true } : {}) }));
    });
    // The exam deadline card on the same page, on from the start.
    await page.route("**/api/reminders/me", (r) => r.fulfill(json({ available: true, email: "release@example.invalid", exam: "kenntnispruefung", state: "confirmed", ...(reminder.mail_held ? { held: true } : {}) })));
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    const t = REMINDER[v.lang];
    const news = page.getByTestId("marketing-consent-status");
    const newsSwitch = page.getByTestId("marketing-consent-switch");
    const card = page.getByTestId("settings-study-nudge");
    const status = page.getByTestId("study-nudge-status");
    const exam = page.getByTestId("exam-reminder-status");
    const shot = async (name: string) => {
      await page.getByTestId("settings-marketing-consent").evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.screenshot({ path: `${evidence}/${name}-${tag(v)}.png` });
    };
    await expect(status).toHaveText(t.on("20:00"), { timeout: 25_000 });
    await expect(news).toHaveText(new RegExp(`^${t.newsOff}`));
    await expect(page.getByText(/pausiert|paused/i)).toHaveCount(0);
    await expect(exam).toContainText("release@example.invalid");
    await shot("settings-reminder-on");
    for (const want of ["true", "false"]) {
      await newsSwitch.click();
      await expect(newsSwitch).toHaveAttribute("aria-checked", want);
      await expect(status).toHaveText(t.on("20:00"));
    }
    await card.getByRole("combobox").selectOption("8");
    await expect(status).toHaveText(t.on("08:00"));
    const toggle = card.getByRole("switch", { name: t.toggle });
    await toggle.click();
    await expect(status).toHaveText(t.off);
    await expect(news).toHaveText(new RegExp(`^${t.newsOff}`));
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(status).toHaveText(t.off, { timeout: 25_000 });
    await noOverflow(page);
    await shot("settings-reminder-off");
    await toggle.click();
    await expect(status).toContainText(t.pending);
    // The do-not-email list holds reminder mail too: the card reads it again after a change on the news card.
    reminder = { ...reminder, opt_in: true, confirmation_pending: false, mail_held: true };
    await newsSwitch.click();
    await expect(status).toContainText(t.held);
    await expect(card).not.toContainText(t.pending);
    await expect(exam).toContainText(t.held);
    await noOverflow(page);
    await shot("settings-reminder-held");
    await page.getByTestId("settings-exam-reminder").evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: `${evidence}/settings-exam-held-${tag(v)}.png` });
    expect(posts).toEqual([{ opt_in: true, channel: "email", hour: 8 }, { opt_in: false, channel: "email", hour: 8 }, { opt_in: true, channel: "email", hour: 8 }]);
    expect(errors).toEqual([]);
    await context.close();
  });
}

/** a-rel-0102-fix: the cards read their state again after a news answer; when that read fails they stay as they are. */
for (const v of VARIANTS.filter((x) => !x.dark)) {
  test(`both reminder cards stay when their second read fails (${tag(v)})`, async ({ page, context }) => {
    await page.setViewportSize({ width: v.width, height: v.height });
    await prepare(context, page, v, { signedIn: true });
    let optIn = false;
    const reads = { study: 0, exam: 0 };
    await page.route("**/api/user/marketing-consent", (r) => {
      if (r.request().method() === "PATCH") optIn = (JSON.parse(r.request().postData() ?? "{}") as { optIn: boolean }).optIn;
      return r.fulfill(json({ available: true, canOptIn: true, optIn, consentAt: "2027-01-04T10:00:00Z", hasEmail: true, addressProven: true, blocked: false }));
    });
    // Works until the news answer is saved, then only errors.
    await page.route("**/api/nudge", (r) => { reads.study++; return optIn ? r.fulfill(json({ error: "synthetic" }, 503)) : r.fulfill(json({ enabled: true, opt_in: true, channel: "email", hour: 20, confirmation_pending: false, email_available: true, telegram_available: false, telegram_handle: null, last_sent: null, mail_held: false })); });
    await page.route("**/api/reminders/me", (r) => { reads.exam++; return optIn ? r.fulfill(json({ error: "synthetic" }, 503)) : r.fulfill(json({ available: true, email: "release@example.invalid", exam: "kenntnispruefung", state: "confirmed" })); });
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    const study = page.getByTestId("study-nudge-status"), exam = page.getByTestId("exam-reminder-status");
    await expect(study).toHaveText(REMINDER[v.lang].on("20:00"), { timeout: 25_000 });
    await expect(exam).toContainText("release@example.invalid");
    const before = { ...reads };
    await page.getByTestId("marketing-consent-switch").click();
    await expect.poll(() => [reads.study > before.study, reads.exam > before.exam]).toEqual([true, true]);
    await page.waitForTimeout(500);
    await expect(study).toHaveText(REMINDER[v.lang].on("20:00"));
    await expect(exam).toContainText("release@example.invalid");
    await noOverflow(page);
    await page.getByTestId("settings-marketing-consent").evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: `${evidence}/settings-second-read-failed-${tag(v)}.png` });
  });
}

function json(body: unknown, status = 200) {
  return { status, contentType: "application/json", body: JSON.stringify(body) };
}

async function noOverflow(page: Page) {
  const m = await measure(page);
  expect(m.scrollWidth, `no horizontal overflow: ${m.offenders.join(", ")}`).toBeLessThanOrEqual(m.innerWidth);
}

test.beforeAll(async ({ request }) => { await assertStandIn(request); });
test.describe.configure({ mode: "parallel" });

for (const v of VARIANTS) {
  test(`register checkbox starts unticked and is sent only when ticked (${tag(v)})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: v.width, height: v.height }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors = trackErrors(page);
    await prepare(context, page, v, { signedIn: false });
    const bodies: unknown[] = [];
    await page.route("**/api/auth", async (route) => {
      bodies.push(JSON.parse(route.request().postData() ?? "{}"));
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "stop here" }) });
    });
    await page.goto("/login?mode=register", { waitUntil: "domcontentloaded" });
    const label = page.getByTestId("register-marketing-consent");
    await label.waitFor({ state: "visible", timeout: 25_000 });
    await expect(label).toContainText(COPY[v.lang].box);
    const box = page.locator("#login-marketing-opt-in");
    await expect(box).not.toBeChecked();
    await noOverflow(page);
    await label.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${evidence}/consent-register-${tag(v)}.png` });

    await page.locator('input[name="given-name"]').fill("Anna");
    await page.locator('input[name="email"]').fill("anna@example.invalid");
    await page.locator('input[name="password"]').fill("correct-horse-1");
    await page.getByRole("button", { name: v.lang === "de" ? "Konto erstellen" : "Create account" }).click();
    await expect.poll(() => bodies.length).toBe(1);
    expect((bodies[0] as { emailRegister: { marketingOptIn?: unknown } }).emailRegister.marketingOptIn).toBe(false);

    await box.check();
    await page.getByRole("button", { name: v.lang === "de" ? "Konto erstellen" : "Create account" }).click();
    await expect.poll(() => bodies.length).toBe(2);
    expect((bodies[1] as { emailRegister: { marketingOptIn?: unknown } }).emailRegister.marketingOptIn).toBe(true);
    // The two answers above are the synthetic 500 this spec forces.
    expect(errors.filter((e) => !/status of 500/.test(e))).toEqual([]);
    await context.close();
  });

  test(`settings switch saves the opt-in (${tag(v)})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: v.width, height: v.height }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors = trackErrors(page);
    await prepare(context, page, v, { signedIn: true });
    const patches: unknown[] = [];
    let optIn = false;
    await page.route("**/api/user/marketing-consent", async (route) => {
      if (route.request().method() === "PATCH") {
        const body = JSON.parse(route.request().postData() ?? "{}") as { optIn: boolean };
        patches.push(body);
        optIn = body.optIn;
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ available: true, canOptIn: true, optIn, consentAt: null, hasEmail: true, addressProven: true, blocked: false }) });
    });
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    const card = page.getByTestId("settings-marketing-consent");
    await card.waitFor({ state: "visible", timeout: 25_000 });
    const sw = page.getByTestId("marketing-consent-switch");
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${evidence}/consent-settings-off-${tag(v)}.png` });
    await sw.click();
    await expect(sw).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("marketing-consent-outcome")).toHaveText(COPY[v.lang].saved);
    await expect(page.getByTestId("marketing-consent-status")).toContainText("release@example.invalid");
    expect(patches).toEqual([{ optIn: true }]);
    await noOverflow(page);
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${evidence}/consent-settings-${tag(v)}.png` });
    expect(errors).toEqual([]);
    await context.close();
  });

  test(`privacy names Intercom and Zoho (${tag(v)})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: v.width, height: v.height }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors = trackErrors(page);
    await prepare(context, page, v, { signedIn: false });
    await page.goto("/privacy", { waitUntil: "domcontentloaded" });
    const section = page.getByTestId("privacy-marketing-consent");
    await section.waitFor({ state: "visible", timeout: 25_000 });
    await expect(section).toContainText(COPY[v.lang].privacy);
    await expect(page.getByText("Intercom, Inc., USA", { exact: false }).first()).toBeVisible();
    await noOverflow(page);
    await section.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${evidence}/consent-privacy-${tag(v)}.png` });
    expect(errors).toEqual([]);
    await context.close();
  });
}
