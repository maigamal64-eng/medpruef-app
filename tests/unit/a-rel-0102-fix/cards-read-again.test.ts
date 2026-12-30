import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { find, mount } from "./hooks";

// a-rel-0102-fix, LOW 3: after an answer about news both reminder cards read
// their state again. A read that fails keeps the card, and a read that began
// before the answer was saved never shows on it.
vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });
const h = vi.hoisted(() => ({ token: "t-0", asked: [] as Array<{ url: string; method: string; answer: (r: Response | Error) => void }> }));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), ...(await import("./hooks")).hooks }));
vi.mock("@/lib/authFetch", () => ({
  authFetch: (url: string, init?: RequestInit) => new Promise<Response>((done, fail) => { h.asked.push({ url, method: init?.method ?? "GET", answer: (r) => (r instanceof Error ? fail(r) : done(r)) }); }),
}));
vi.mock("@/lib/auth", () => ({ getSessionToken: () => h.token }));
vi.mock("@/lib/announce", () => ({ announce: () => {} }));
import StudyNudgeCard from "@/components/settings/StudyNudgeCard";
import { useExamReminder } from "@/lib/hooks/useExamReminder";
import { studyNudgeCopy } from "@/components/settings/study-nudge-copy";
import { NEWS_CONSENT_CHANGED } from "@/lib/marketing-consent/changed";

const settle = () => new Promise((r) => setTimeout(r, 0));
/** Answers the n-th request of this test. */
const answer = async (n: number, body: unknown, status = 200) => { h.asked[n].answer(body instanceof Error ? body : new Response(typeof body === "string" ? body : JSON.stringify(body), { status })); await settle(); };
const newsAnswered = () => { window.dispatchEvent(new Event(NEWS_CONSENT_CHANGED)); };
const FAILED: Array<[string, unknown, number]> = [["an error answer", { error: "Could not load" }, 503], ["no connection", new TypeError("Failed to fetch"), 0], ["an answer cut off on the way", "{\"enabled\":tr", 200]];

let n = 0;
const mounted: Array<{ unmount: () => void }> = [];
const leave = () => { while (mounted.length) mounted.pop()!.unmount(); };
beforeEach(() => { h.token = `t-${++n}`; h.asked = []; vi.stubGlobal("window", new EventTarget()); });
afterEach(() => { leave(); vi.unstubAllGlobals(); });

describe("the study reminder card", () => {
  const c = studyNudgeCopy("de");
  const STATE = { enabled: true, opt_in: true, channel: "email", hour: 9, confirmation_pending: false, email_available: true, telegram_available: false, telegram_handle: null, last_sent: null, mail_held: false };
  const ON = c.on(c.email, "09:00");
  const card = () => { const m = mount(() => StudyNudgeCard({ lang: "de" })); mounted.push(m); return { status: () => find(m.out, "data-testid", "study-nudge-status")?.children ?? null, tap: (on: boolean) => (find(m.out, "label", c.switchLabel)!.onChange as (v: boolean) => void)(on) }; };

  for (const [name, body, status] of FAILED) it(`stays when the second read fails: ${name}`, async () => {
    const k = card();
    await answer(0, STATE);
    expect(k.status()).toBe(ON);
    newsAnswered();
    await answer(1, body, status);
    expect(k.status()).toBe(ON);
  });
  it("goes when the second read says the sender is off, and never shows on a failed first read", async () => {
    const k = card();
    await answer(0, STATE); newsAnswered(); await answer(1, { enabled: false, opt_in: null, channel: "email" });
    expect(k.status()).toBeNull();
    const first = card();
    await answer(2, { error: "Could not load" }, 503);
    expect(first.status()).toBeNull();
  });
  it("a first read that ends after the second does not bring the old state back", async () => {
    const k = card();
    newsAnswered();
    await answer(1, { ...STATE, mail_held: true });
    expect(k.status()).toBe(c.held);
    await answer(0, STATE);
    expect(k.status()).toBe(c.held);
  });
  it("a read that began before the learner's own change does not undo it on the card", async () => {
    const k = card();
    await answer(0, STATE); newsAnswered();
    k.tap(false);
    await answer(2, { ok: true, opt_in: false, channel: "email" });
    expect(k.status()).toBe(c.off);
    await answer(1, STATE);
    expect(k.status()).toBe(c.off);
  });
});

describe("the exam deadline card", () => {
  const VIEW = { available: true, email: "doc@example.org", exam: "kenntnispruefung", state: "confirmed" };
  const SHOWN = { email: "doc@example.org", exam: "kenntnispruefung", state: "confirmed" };
  const surface = () => { const m = mount(() => useExamReminder()); mounted.push(m); return m; };

  for (const [name, body, status] of FAILED) it(`stays when the second read fails: ${name}`, async () => {
    const k = surface();
    await answer(0, VIEW);
    expect(k.out.view).toEqual(SHOWN);
    newsAnswered();
    await answer(1, body, status);
    expect(k.out.view).toEqual(SHOWN);
    // What failed is not kept: the next surface asks again.
    surface();
    expect(h.asked).toHaveLength(3);
  });
  it("goes when the second read says there is no such card, or another account signed in", async () => {
    const k = surface();
    await answer(0, VIEW); newsAnswered(); await answer(1, { available: false });
    expect(k.out.view).toBeNull();
    for (const late of [VIEW, new TypeError("Failed to fetch")]) {
      leave(); h.token = `t-${++n}`; h.asked = [];
      const other = surface();
      await answer(0, VIEW); newsAnswered();
      h.token = `t-${++n}`;
      await answer(1, late);
      expect(other.out.view).toBeNull();
    }
  });
  it("a read that began before the answer was saved is not used again: a new one is sent, the late answer is dropped", async () => {
    const k = surface();
    newsAnswered();
    expect(h.asked).toHaveLength(2);
    await answer(1, { ...VIEW, held: true });
    expect(k.out.view).toEqual({ ...SHOWN, held: true });
    await answer(0, VIEW);
    expect(k.out.view).toEqual({ ...SHOWN, held: true });
    // Nor does it reach the next surface through the kept state.
    expect(surface().out.view).toBeNull(); await settle();
    expect(h.asked).toHaveLength(2);
  });
  it("the late answer comes first: the card waits for the new one", async () => {
    const k = surface();
    newsAnswered();
    await answer(0, VIEW);
    expect(k.out.view).toBeNull();
    await answer(1, { ...VIEW, held: true });
    expect(k.out.view).toEqual({ ...SHOWN, held: true });
  });
  it("two surfaces on one page share the new read", async () => {
    const a = surface(), b = surface();
    await answer(0, VIEW);
    newsAnswered();
    expect(h.asked).toHaveLength(2);
    await answer(1, { ...VIEW, held: true });
    expect([a.out.view, b.out.view]).toEqual([{ ...SHOWN, held: true }, { ...SHOWN, held: true }]);
  });
  it("a read that began before the learner's own change does not undo it on the card", async () => {
    const k = surface();
    await answer(0, VIEW); newsAnswered();
    const done = k.out.optOut();
    await answer(2, { ...VIEW, state: "off" });
    expect(await done).toBe("turned_off");
    expect(k.out.view?.state).toBe("off");
    await answer(1, VIEW);
    expect(k.out.view?.state).toBe("off");
  });
});
