import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { find, mount } from "./hooks";

// a-rel-0102-fix, LOW 3: after an answer about news both reminder cards read
// their state again. A read that fails keeps the card, and a read that began
// before a save is always followed by a new one, whatever order things end in.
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
import { stateReader } from "@/lib/hooks/state-reader";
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
  const card = () => { const m = mount(() => StudyNudgeCard({ lang: "de" })); mounted.push(m); const select = () => find(m.out, (_, type) => type === "select")!; return { status: () => find(m.out, (p) => p["data-testid"] === "study-nudge-status")?.children ?? null, tap: (on: boolean) => (find(m.out, (p) => p.label === c.switchLabel)!.onChange as (v: boolean) => void)(on), hour: () => select().value, pick: (hour: number) => (select().onChange as (e: unknown) => void)({ target: { value: String(hour) } }) }; };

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
  it("the first read is still on its way when news is answered: a new one follows it and has the last word", async () => {
    const k = card();
    newsAnswered();
    expect(h.asked).toHaveLength(1);
    await answer(0, STATE);
    expect(h.asked).toHaveLength(2);
    await answer(1, { ...STATE, mail_held: true });
    expect(k.status()).toBe(c.held);
    expect(h.asked).toHaveLength(2);
  });
  it("and when that new one fails, the card shows what the first one brought", async () => {
    const k = card();
    newsAnswered();
    await answer(0, STATE); await answer(1, { error: "Could not load" }, 503);
    expect(k.status()).toBe(ON);
  });
  it("a read that began before the learner's own change does not undo it, and what it missed is read again", async () => {
    const k = card();
    await answer(0, STATE); newsAnswered();
    k.tap(false);
    await answer(2, { ok: true, opt_in: false, channel: "email" });
    expect(k.status()).toBe(c.off);
    await answer(1, STATE);
    expect(k.status()).toBe(c.off);
    await answer(3, { ...STATE, opt_in: false, mail_held: true });
    expect(k.status()).toBe(c.off);
    expect(h.asked).toHaveLength(4);
  });
  for (const [name, held, status] of [["a no that blocks", true, c.held], ["a yes that lifts the block", false, c.on(c.email, "08:00")]] as const) {
    it(`the hour is changed and news answered before the save returns, ${name}: the card ends with both`, async () => {
      const k = card();
      await answer(0, { ...STATE, mail_held: !held });
      k.pick(8); newsAnswered();
      await answer(2, { ...STATE, mail_held: held });
      await answer(1, { ok: true, opt_in: true, channel: "email", hour: 8 });
      expect(k.status()).toBe(status);
      expect(k.hour()).toBe(8);
      expect(h.asked).toHaveLength(3);
    });
    it(`the same, but the save returns first, ${name}`, async () => {
      const k = card();
      await answer(0, { ...STATE, mail_held: !held });
      k.pick(8); newsAnswered();
      await answer(1, { ok: true, opt_in: true, channel: "email", hour: 8 });
      await answer(2, { ...STATE, mail_held: held });
      await answer(3, { ...STATE, hour: 8, mail_held: held });
      expect(k.status()).toBe(status);
      expect(k.hour()).toBe(8);
    });
  }
  it("a save that fails puts back only its own fields", async () => {
    const k = card();
    await answer(0, STATE);
    k.pick(8); newsAnswered();
    expect(k.hour()).toBe(8);
    await answer(2, { ...STATE, mail_held: true });
    await answer(1, { error: "Could not save" }, 503);
    expect(k.hour()).toBe(9);
    expect(k.status()).toBe(c.held);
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
  it("a read that began before the answer was saved is not reused: a new one follows, and only that one is kept", async () => {
    const k = surface();
    newsAnswered();
    await answer(0, VIEW);
    expect(h.asked).toHaveLength(2);
    await answer(1, { ...VIEW, held: true });
    expect(k.out.view).toEqual({ ...SHOWN, held: true });
    // The next surface takes the kept state and asks nothing.
    const later = surface(); await settle();
    expect(later.out.view).toEqual({ ...SHOWN, held: true });
    expect(h.asked).toHaveLength(2);
  });
  it("when that new one fails, the card shows what the first one brought, and the next surface asks again", async () => {
    const k = surface();
    newsAnswered();
    await answer(0, VIEW); await answer(1, { error: "Could not load" }, 503);
    expect(k.out.view).toEqual(SHOWN);
    surface();
    expect(h.asked).toHaveLength(3);
  });
  it("two surfaces on one page share the new read", async () => {
    const a = surface(), b = surface();
    await answer(0, VIEW);
    newsAnswered();
    expect(h.asked).toHaveLength(2);
    await answer(1, { ...VIEW, held: true });
    expect([a.out.view, b.out.view]).toEqual([{ ...SHOWN, held: true }, { ...SHOWN, held: true }]);
    expect(h.asked).toHaveLength(2);
  });
  it("a read that began before the learner's own change does not undo it, and is asked again", async () => {
    const k = surface();
    await answer(0, VIEW); newsAnswered();
    const done = k.out.optOut();
    await answer(2, { ...VIEW, state: "off" });
    expect(await done).toBe("turned_off");
    expect(k.out.view?.state).toBe("off");
    await answer(1, VIEW);
    expect(k.out.view?.state).toBe("off");
    await answer(3, { ...VIEW, state: "off" });
    expect(k.out.view?.state).toBe("off");
    expect(h.asked).toHaveLength(4);
  });
  it("a tap that began before news was answered does not bring the old state back, on the card or for the next surface", async () => {
    const k = surface();
    await answer(0, { ...VIEW, state: "off" });
    const done = k.out.optIn();
    newsAnswered();
    await answer(2, { ...VIEW, state: "off" });
    await answer(1, { ...VIEW, state: "pending", mail: "sent" });
    expect(await done).toBe("sent");
    await answer(3, { ...VIEW, state: "pending", held: true });
    expect(k.out.view).toEqual({ ...SHOWN, state: "pending", held: true });
    const later = surface(); await settle();
    expect(later.out.view).toEqual({ ...SHOWN, state: "pending", held: true });
    expect(h.asked).toHaveLength(4);
  });
  it("the same learner gets a new token while the card is open: a tap still moves it", async () => {
    const k = surface();
    await answer(0, { ...VIEW, state: "off" });
    h.token = `t-${++n}`;
    const done = k.out.optIn();
    await answer(1, { ...VIEW, state: "pending", mail: "sent" });
    expect(await done).toBe("sent");
    expect(k.out.view?.state).toBe("pending");
  });
});

describe("the reader both cards use", () => {
  /** A state on the server that saves move, read with answers that take as long as the test wants. */
  const world = () => {
    const w = { server: 0, shown: [] as Array<[number, boolean]>, waiting: [] as Array<() => void>, asked: 0 };
    const reader = stateReader(async () => { w.asked++; const seen = w.server; await new Promise<void>((r) => { w.waiting.push(r); }); return seen; }, (state: number, current) => { w.shown.push([state, current]); });
    return { w, reader, end: async () => { w.waiting.shift()!(); await settle(); } };
  };
  it("never two requests at a time; the last state shown is always the last one saved", async () => {
    const { w, reader, end } = world();
    void reader.read(); void reader.read();
    for (let save = 1; save <= 3; save++) { w.server = save; void reader.again(); }
    expect(w.asked).toBe(1);
    await end(); await end();
    expect(w.shown).toEqual([[0, false], [3, true]]);
    expect([w.asked, w.waiting.length]).toEqual([2, 0]);
  });
  it("a new read starts at once after the last one ended", async () => {
    const { w, reader, end } = world();
    void reader.read(); await end();
    w.server = 5; void reader.again();
    expect(w.asked).toBe(2);
    await end();
    expect(w.shown.at(-1)).toEqual([5, true]);
  });
  it("an answer that never ends counts as failed after ten seconds and does not block the next read", async () => {
    vi.useFakeTimers();
    try {
      const { w, reader } = world();
      const first = reader.read();
      await vi.advanceTimersByTimeAsync(9_999);
      void reader.again();
      expect(w.asked).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(w.asked).toBe(2);
      w.waiting[1](); await first;
      // The late answer of the first read changes nothing any more.
      w.waiting[0](); await vi.advanceTimersByTimeAsync(0);
      expect(w.shown).toEqual([[0, true]]);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it("the card's own save needs no read when none is on its way", async () => {
    const { w, reader, end } = world();
    void reader.read(); await end();
    reader.saved(); await settle();
    expect(w.asked).toBe(1);
  });
});
