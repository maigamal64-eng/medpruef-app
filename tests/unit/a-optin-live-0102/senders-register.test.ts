import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * a-optin-live-0102: every file in src and scripts that can send a mail or a
 * Telegram message, and why it may. A new sender fails this test until it is
 * ruled here: gated on the opt-in, or service mail with one reason.
 *
 *   gated    promotion; reads marketingAllowed (loadMarketingAllowed)
 *   service  about the learner's own account, access, payment or request
 *   own      a reminder with its own confirmed consent
 *   reply    answers a message the person just sent to the bot
 *   team     goes to us, never to a learner
 *   refused  a real run is refused in code
 *   door     the shared send function; its callers are ruled
 */
type Rule = "gated" | "service" | "own" | "reply" | "team" | "refused" | "door";
const REGISTER: Record<string, [Rule, string]> = {
  "src/lib/day1-ask/run.ts": ["gated", "asks a new learner for the exam date a day after sign-up"],
  "src/lib/trial-end-notice/run.ts": ["gated", "points to a plan before a trial ends (mail and Telegram)"],
  "src/lib/access-ended/run.ts": ["gated", "points to the plans the day after a paid pass ended"],
  "scripts/mail/send-one.ts": ["gated", "one hand-sent mail; the marketing category reads the opt-in"],

  "src/lib/reminders/access-ending.ts": ["service", "tells a learner when their own access ends (ruling of 6 Nov)"],
  "scripts/reminders/access-ending-preview.ts": ["team", "test copy of that mail, only to our own addresses"],
  "src/lib/renewal-notice/run.ts": ["service", "says before a renewal when and what is charged"],
  "src/lib/precharge-trial-reminder.ts": ["service", "says before a card trial ends when and what is charged"],
  "src/lib/pricing-v2/half-year-server.ts": ["service", "renewal, stop and guard notices of a running half-year plan"],
  "src/lib/pricing-v2/ticket-server.ts": ["service", "says when the learner's own Guarantee Ticket ends"],
  "src/app/api/webhooks/whop/route.ts": ["service", "a failed payment on a running contract"],
  "src/app/api/cron/dunning-held/route.ts": ["service", "the same failed-payment mail, sent later"],
  "src/lib/admin/puyp-decision.ts": ["service", "answers the learner's own extension request"],
  "src/lib/reports/notify-reporter.ts": ["service", "answers the learner's own question report"],
  "src/lib/email-confirm/server.ts": ["service", "confirms the address the learner registered"],
  "src/app/api/user/link-email/start/route.ts": ["service", "confirms the address the learner asked to link"],
  "src/lib/telegram-link/notice.ts": ["service", "security notice: Telegram was linked to the account"],
  "src/lib/reminders/exam-consent.ts": ["service", "the confirmation link the person asked for"],
  "src/lib/reminders/study-consent.ts": ["service", "the confirmation link the learner asked for"],
  "src/lib/intercom/telegram-bridge.ts": ["service", "carries a support answer to the chat it was asked in"],

  "src/lib/reminders/exam.ts": ["own", "registration deadlines, confirmed by a link of its own"],
  // Ruling of 30 Dec 2026: the learner asked for this reminder, confirmed it and picked the hour, so tying
  // it to a yes for offers would make that yes less free (GDPR Art. 7(4)); it carries no offer, plan or price.
  "src/lib/reminders/study.ts": ["own", "the study reminder the learner switched on and confirmed (mail and Telegram)"],

  "src/lib/telegram-frage.ts": ["reply", "answers /frage"],
  "src/app/api/telegram/webhook/route.ts": ["reply", "answers /start, sign-in and link messages; forwards free text to us"],

  "src/lib/whop-signal.ts": ["team", "payment signals"],
  "src/app/api/support/contact/route.ts": ["team", "the contact form, to our support address"],
  "src/app/api/cron/checkout-failure-watch/route.ts": ["team", "checkout alarm"],
  "src/app/api/cron/db-health-watch/route.ts": ["team", "database alarm"],
  "src/app/api/cron/admin-action-alert/route.ts": ["team", "admin alarm"],

  "scripts/whop/amount-hold-notify.py": ["team", "a payment the amount guard held, to [name]"],
  "scripts/whop/membership-denied-notify.py": ["team", "a payment that gave no access, to [name]"],

  "scripts/broadcast-telegram.mjs": ["refused", "news over Telegram has no consent to read"],

  "src/app/api/cron/trial-reminder/route.ts": ["door", "the daily run; calls the ruled senders and sends nothing itself"],
  "src/lib/mail-suppression/index.ts": ["door", "checks the do-not-email list, then sends"],
  "src/lib/reminders/common.ts": ["door", "reserves and sends one reminder; called by exam.ts and study.ts"],
  "src/lib/email/zoho.ts": ["door", "the mail provider"],
  "src/lib/telegram.ts": ["door", "the customer bot"],
};

const SENDS = /import \{[^}]*\bsendZohoEmail\b[^}]*\} from|\b(sendZohoEmail|sendUnlessSuppressed|sendCustomerBotMessage|deliverBatch)\s*\(|api\.telegram\.org\/bot[^"'`]*\/sendMessage|["']sendMessage["']|accounts\/\$\{accountId\}\/messages|\bsend(Photo|Document|Video|Animation|MediaGroup)\b|intercomRequest\([^)]{0,80}["'`]POST["'`],\s*["'`]\/(messages|conversations)|notify\.py/;
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*(\/\/|#).*$/gm, "");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return name === "node_modules" ? [] : files(p);
    return /\.(ts|tsx|mts|mjs|js|py|sh)$/.test(name) ? [p] : [];
  });
}
const read = (file: string) => readFileSync(file, "utf8");

describe("every sender is ruled", () => {
  it("the register names exactly the files that can send", () => {
    const found = ["src", "scripts"].flatMap(files).filter((f) => SENDS.test(code(read(f)))).sort();
    expect(found).toEqual(Object.keys(REGISTER).sort());
  });
  it("the pattern also sees a sender that only passes the function on", () => {
    expect(SENDS.test('import { sendZohoEmail } from "@/lib/email/zoho";\nconst post = sendZohoEmail;')).toBe(true);
    expect(SENDS.test('import type { SendZohoEmailArgs } from "@/lib/email/zoho";')).toBe(false);
  });
  it("the pattern also sees a new Intercom message or reply, and a picture sent by the bot", () => {
    for (const line of ['intercomRequest(cfg, "POST", "/messages", {})', 'intercomRequest("POST", `/conversations/${id}/reply`, {})', "fetch(`${BOT}/sendPhoto`)"]) expect(SENDS.test(line), line).toBe(true);
    expect(SENDS.test('intercomRequest(cfg, "POST", "/contacts/search", {})')).toBe(false);
  });
  it("every gated sender reads the opt-in", () => {
    for (const [file, [rule]] of Object.entries(REGISTER)) {
      if (rule === "gated") expect(code(read(file)), file).toMatch(/loadMarketingAllowed\)?\(/);
    }
  });
  it("a reminder with its own consent never asks for the opt-in, and still goes through the do-not-email list", () => {
    const own = Object.keys(REGISTER).filter((f) => REGISTER[f][0] === "own");
    expect(own).toEqual(["src/lib/reminders/exam.ts", "src/lib/reminders/study.ts"]);
    for (const f of own) expect(code(read(f)), f).toMatch(/\bdeliverBatch\(/);
    const readers = ["src", "scripts"].flatMap(files).filter((f) => /marketing-consent\/senders["']/.test(code(read(f)))).sort();
    expect(readers).toEqual(["scripts/mail/send-one.ts", "src/lib/access-ended/run.ts", "src/lib/day1-ask/run.ts", "src/lib/reminders/access-ending.ts", "src/lib/trial-end-notice/run.ts"]);
  });
  it("no sender outside the gated ones uses the marketing category, except the ruled access-ending mail", () => {
    const marketing = Object.keys(REGISTER).filter((f) => /sendUnlessSuppressed\([\s\S]{0,60}?["']marketing["']/.test(code(read(f))));
    // Its category stays "marketing", so a Stopp by mail still holds it: ruled service, and never more mail than before.
    expect(marketing.filter((f) => REGISTER[f][0] !== "gated").sort()).toEqual(["scripts/reminders/access-ending-preview.ts", "src/lib/reminders/access-ending.ts"]);
  });
  it("there is no browser push", () => {
    for (const f of ["src", "public"].flatMap(files)) expect(code(read(f)), f).not.toMatch(/PushManager|showNotification|web-push/);
  });
});
