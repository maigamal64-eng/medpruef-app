/** assistant-1225, SPEC sections 3.3 to 3.7: the conversation under one answered card. */
import { describe, expect, it, vi } from "vitest";
import { createHelpThread, type HelpThreadDeps, type HelpPostResult } from "@/components/ai-help/help-thread";

const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const ok = (reply: string): HelpPostResult => ({ status: 200, body: { reply }, retryAfter: null });

function setup(over: Partial<HelpThreadDeps> = {}) {
  let now = 1_000;
  const track = vi.fn();
  const post = vi.fn(async () => ok("**Weil.** Kurz.")) as ReturnType<typeof vi.fn> & HelpThreadDeps["post"];
  const readStored = vi.fn(async () => null) as ReturnType<typeof vi.fn> & HelpThreadDeps["readStored"];
  const thread = createHelpThread({ questionId: 42, topic: "Innere Medizin", uiLang: "de", selected: ["Aspirin"], firstPrompt: "Erkläre.", post, readStored, offline: () => false, now: () => now, track, ...over });
  thread.open();
  return { thread, track, post, readStored, tick: (ms: number) => { now += ms; } };
}

describe("Pro: the answer comes without typing", () => {
  it("asks once for 'why' with the learner's option, however often the tab is opened", async () => {
    const { thread, post, track, tick } = setup();
    thread.start("chat");
    expect(thread.get().pending).toMatchObject({ kind: "why", ask: null });
    thread.start("chat");
    tick(4_000);
    await flush();
    thread.start("chat");
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toEqual({ messages: [{ role: "user", content: "Erkläre." }], questionId: 42, lang: "de", help: { kind: "why", selected: ["Aspirin"], lang: "de" } });
    expect(thread.get()).toMatchObject({ pending: null, failure: null, turns: [{ kind: "why", ask: null, text: "**Weil.** Kurz.", lang: "de", stored: false, vote: null }] });
    expect(track).toHaveBeenCalledWith("ai_help_answer", { kind: "why", ms: "3to6s", stored: false });
  });
  it("a follow up carries the thread and its label; the answer is added below", async () => {
    const { thread, post } = setup();
    thread.start("chat"); await flush();
    thread.ask({ kind: "simpler", text: "Einfacher erklären" });
    thread.ask({ kind: "memory", text: "Merksatz" });
    await flush();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][0]).toEqual({
      messages: [{ role: "assistant", content: "**Weil.** Kurz." }, { role: "user", content: "Einfacher erklären" }],
      questionId: 42, lang: "de", help: { kind: "simpler", selected: ["Aspirin"], lang: "de" },
    });
    expect(thread.get().turns.map((t) => t.ask)).toEqual([null, "Einfacher erklären"]);
  });
  it("the language chip switches the thread only once its answer is there", async () => {
    const { thread, post } = setup({ post: vi.fn().mockResolvedValueOnce(ok("Weil.")).mockResolvedValueOnce({ status: 503, body: null, retryAfter: null }).mockResolvedValue(ok("عشان كده الإجابة غلط")) });
    void post;
    thread.start("chat"); await flush();
    thread.ask({ kind: "language", text: "بالعربي", lang: "ar" }); await flush();
    expect(thread.get()).toMatchObject({ lang: "de", failure: { kind: "server", retryable: true } });
    thread.retry(); await flush();
    expect(thread.get().lang).toBe("ar");
    expect(thread.get().turns.at(-1)).toMatchObject({ lang: "ar", kind: "language" });
  });
  it("never sends more than the route accepts", async () => {
    const { thread, post } = setup();
    thread.start("chat"); await flush();
    for (let i = 0; i < 14; i++) { thread.ask({ kind: "own", text: `Frage ${i}` }); await flush(); }
    const last = post.mock.calls.at(-1)![0] as { messages: Array<{ role: string; content: string }> };
    expect(last.messages.length).toBeLessThanOrEqual(20);
    expect(last.messages.at(-1)).toEqual({ role: "user", content: "Frage 13" });
  });
});

describe("T1-05: leaving the tab and coming back", () => {
  it("keeps every message, also the first time, and asks nothing again", async () => {
    const { thread, post } = setup();
    thread.start("chat"); await flush();
    thread.ask({ kind: "own", text: "Und Heparin?" }); await flush();
    const before = thread.get().turns;
    for (let i = 0; i < 3; i++) { thread.start("chat"); await flush(); }
    expect(thread.get().turns).toBe(before);
    expect(before.map((t) => t.ask)).toEqual([null, "Und Heparin?"]);
    expect(post).toHaveBeenCalledTimes(2);
  });
  it("the waiting line becomes the answer in place (same id, so focus and scroll stay)", async () => {
    const { thread } = setup();
    thread.start("chat"); await flush();
    thread.ask({ kind: "simpler", text: "Einfacher erklären" });
    const id = thread.get().pending!.id;
    await flush();
    expect(thread.get().turns.at(-1)!.id).toBe(id);
  });
});

it("the answer to a typed question is marked with the language it is in (T3-08)", async () => {
  const { thread } = setup({ post: vi.fn().mockResolvedValueOnce(ok("Weil.")).mockResolvedValue(ok("The right coronary artery supplies the inferior wall, and that is why the changes are in the leads of the lower side.")) });
  thread.start("chat"); await flush();
  thread.ask({ kind: "own", text: "Why the RCA?" }); await flush();
  expect(thread.get().turns.map((t) => t.lang)).toEqual(["de", "en"]);
  expect(thread.get().lang).toBe("de");
});

describe("faults", () => {
  it("a late answer stays in its own thread: nobody is told, and the learner who comes back to this card reads it without a new call", async () => {
    let answer: (r: HelpPostResult) => void = () => {};
    const post = vi.fn(() => new Promise<HelpPostResult>((r) => { answer = r; }));
    const { thread, track } = setup({ post });
    const told = vi.fn();
    thread.start("chat");
    const leave = thread.subscribe(told);
    leave(); thread.close();
    answer(ok("Spät"));
    await flush();
    expect(told).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalledWith("ai_help_answer", expect.anything());
    thread.open(); thread.start("chat"); await flush();
    expect(thread.get()).toMatchObject({ pending: null, turns: [{ text: "Spät" }] });
    expect(post).toHaveBeenCalledTimes(1);
  });
  it("a failure after the card is gone leaves nothing hanging: the next opening asks again", async () => {
    let answer: (r: HelpPostResult) => void = () => {};
    const post = vi.fn().mockImplementationOnce(() => new Promise<HelpPostResult>((r) => { answer = r; })).mockResolvedValue(ok("Weil."));
    const { thread, track } = setup({ post });
    thread.start("chat"); thread.close();
    answer({ status: 503, body: null, retryAfter: null }); await flush();
    expect(track).not.toHaveBeenCalledWith("ai_help_fail", expect.anything());
    thread.open(); thread.start("chat"); await flush();
    expect(thread.get()).toMatchObject({ pending: null, failure: null, turns: [{ text: "Weil." }] });
  });
  it("review 1, finding 3: at a limit or in an outage a Pro learner still reads the stored text, with the reason", async () => {
    const post = vi.fn().mockResolvedValueOnce({ status: 429, body: { error: "daily_limit", retry_after: 60 }, retryAfter: null }).mockResolvedValue(ok("Weil."));
    const { thread, track } = setup({ post, readStored: async () => ({ text: "Gespeichert.", lang: "de" }) });
    thread.start("chat"); await flush();
    expect(thread.get()).toMatchObject({ pending: null, failure: { kind: "daily_limit" }, turns: [{ text: "Gespeichert.", stored: true, ask: null }] });
    expect(track).toHaveBeenCalledWith("ai_help_fail", { reason: "daily_limit" });
    expect(track).toHaveBeenCalledWith("ai_help_answer", { kind: "why", ms: "lt1s", stored: true });
    // The personal answer takes its place once it is there.
    thread.retry(); await flush();
    expect(thread.get()).toMatchObject({ failure: null, turns: [{ text: "Weil.", stored: false }] });
  });
  it("a failed follow up never brings the stored text, and offline asks for nothing", async () => {
    const readStored = vi.fn(async () => ({ text: "Gespeichert.", lang: "de" as const }));
    const post = vi.fn().mockResolvedValueOnce(ok("Weil.")).mockResolvedValue({ status: 503, body: null, retryAfter: null });
    const a = setup({ post, readStored });
    a.thread.start("chat"); await flush();
    a.thread.ask({ kind: "simpler", text: "Einfacher erklären" }); await flush();
    expect(a.thread.get().turns).toHaveLength(1);
    const b = setup({ post: vi.fn().mockRejectedValue(new TypeError("x")), readStored, offline: () => true });
    b.thread.start("chat"); await flush();
    expect(b.thread.get()).toMatchObject({ turns: [], failure: { kind: "offline" } });
    expect(readStored).not.toHaveBeenCalled();
  });
  it("review 2, finding 5: a follow up that fails after the card is gone keeps the answers and asks nothing on return", async () => {
    const { thread, post } = setup({ post: vi.fn().mockResolvedValueOnce(ok("Weil.")).mockRejectedValueOnce(new Error("cut")).mockResolvedValue(ok("nicht gefragt")) });
    void post;
    thread.start("chat"); await flush();
    thread.ask({ kind: "simpler", text: "Einfacher erklären" });
    thread.close(); await flush();
    thread.open(); thread.start("chat"); await flush();
    expect(thread.get()).toMatchObject({ pending: null, turns: [{ text: "Weil." }] });
    expect(thread.get().turns).toHaveLength(1);
  });
  it("review 2, finding 5: a limit is forgotten when it is over, not before", async () => {
    const post = vi.fn().mockResolvedValueOnce({ status: 429, body: { error: "quota_exceeded", retry_after: 450 }, retryAfter: null }).mockResolvedValue(ok("Weil."));
    const { thread, tick } = setup({ post });
    thread.start("chat"); await flush();
    expect(thread.get().failure).toEqual({ kind: "daily_limit", retryable: false, resetAt: new Date(451_000) });
    thread.close(); tick(100_000); thread.open(); thread.start("chat"); await flush();
    expect(post).toHaveBeenCalledTimes(1);
    thread.close(); tick(400_000); thread.open(); thread.start("chat"); await flush();
    expect(post).toHaveBeenCalledTimes(2);
    expect(thread.get()).toMatchObject({ failure: null, turns: [{ text: "Weil." }] });
  });
  it("a failed first answer shows why and retries; opening the tab again does not ask by itself", async () => {
    const post = vi.fn().mockResolvedValueOnce({ status: 429, body: { error: "daily_limit", retry_after: 60 }, retryAfter: null }).mockResolvedValue(ok("Weil."));
    const { thread, track } = setup({ post });
    thread.start("chat"); await flush();
    expect(thread.get()).toMatchObject({ pending: null, failure: { kind: "daily_limit", retryable: false } });
    expect(track).toHaveBeenCalledWith("ai_help_fail", { reason: "daily_limit" });
    thread.start("chat"); await flush();
    expect(post).toHaveBeenCalledTimes(1);
    thread.retry(); await flush();
    expect(thread.get()).toMatchObject({ failure: null, turns: [{ kind: "why" }] });
  });
  it("an own question that failed comes back into the field", async () => {
    const post = vi.fn().mockResolvedValueOnce(ok("Weil.")).mockRejectedValueOnce(new DOMException("t", "TimeoutError"));
    const { thread } = setup({ post });
    thread.start("chat"); await flush();
    thread.setDraft("Warum nicht Heparin?");
    thread.ask({ kind: "own", text: "Warum nicht Heparin?" });
    expect(thread.get().draft).toBe("");
    await flush();
    expect(thread.get()).toMatchObject({ draft: "Warum nicht Heparin?", failure: { kind: "timeout" } });
    expect(thread.get().turns).toHaveLength(1);
  });
  it("an empty reply is a failure, not an empty answer", async () => {
    const { thread } = setup({ post: async () => ok("  ") });
    thread.start("chat"); await flush();
    expect(thread.get()).toMatchObject({ turns: [], failure: { kind: "server" } });
  });
});

describe("without Pro: a stored text or the honest line, never a new call", () => {
  it("shows the stored text", async () => {
    const { thread, post, track } = setup({ readStored: async () => ({ text: "Gespeichert.", lang: "de" }) });
    thread.start("credits"); await flush();
    expect(thread.get()).toMatchObject({ noStored: false, turns: [{ text: "Gespeichert.", stored: true }] });
    expect(post).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("ai_help_answer", { kind: "why", ms: "lt1s", stored: true });
  });
  it("says so when there is none, and offers a retry when the read failed", async () => {
    const none = setup();
    none.thread.start("none"); await flush();
    expect(none.thread.get()).toMatchObject({ noStored: true, turns: [], failure: null });
    const failed = setup({ readStored: vi.fn().mockRejectedValueOnce(new TypeError("x")).mockResolvedValue(null) });
    failed.thread.start("none"); await flush();
    expect(failed.thread.get()).toMatchObject({ noStored: false, failure: { kind: "network" } });
    failed.thread.retry(); await flush();
    expect(failed.thread.get()).toMatchObject({ noStored: true, failure: null });
  });
});

describe("one vote per answer", () => {
  it("counts once", async () => {
    const { thread, track } = setup();
    thread.start("chat"); await flush();
    const id = thread.get().turns[0].id;
    thread.vote(id, "no"); thread.vote(id, "yes");
    expect(thread.get().turns[0].vote).toBe("no");
    expect(track.mock.calls.filter((c) => c[0] === "ai_help_vote")).toEqual([["ai_help_vote", { kind: "why", vote: "no" }]]);
  });
});
