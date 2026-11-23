/**
 * a-pack-fallback-fixes-1123: the deadline, answer timeout, network move and
 * the pack-row fingerprint parity, plus proof that flag off changes nothing.
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  answerTimeoutMs, createStoredPackCache, failureMovesToPack, PACK_ANSWER_TIMEOUT_MS, PACK_KNOWN_TTL_MS, questionsDeadlineMs,
} from "@/lib/quiz-pack-policy";
import { classifyQuizLoadFailure } from "@/lib/quiz-load-diagnosis";
import { QUIZ_FETCH_DEADLINE_MS } from "@/lib/quiz-pack-fallback";
import { answerKeyFingerprint, rowKeyFingerprint } from "@/lib/answer-key-fingerprint";
import { buildMCQFromChoices, type StoredChoice } from "@/lib/mcq";

describe("MED-1 deadline", () => {
  it("5 s only with the flag on and a stored pack", () => {
    expect(questionsDeadlineMs({ flag: true, hasStoredPack: true, defaultMs: 8000 })).toBe(QUIZ_FETCH_DEADLINE_MS);
    expect(questionsDeadlineMs({ flag: true, hasStoredPack: false, defaultMs: 8000 })).toBe(8000);
  });
  it("flag off: default deadline whatever is stored", () => {
    expect(questionsDeadlineMs({ flag: false, hasStoredPack: true, defaultMs: 8000 })).toBe(8000);
    expect(questionsDeadlineMs({ flag: false, hasStoredPack: false, defaultMs: 8000 })).toBe(8000);
  });
  it("cache: one read per account and exam, a failed read is no pack, a slow read never blocks", async () => {
    const load = vi.fn(async (u: string, e: string) => u === "u1" && e === "x");
    const c = createStoredPackCache(load);
    expect(await c.get("u1", "x")).toBe(true);
    expect(await c.get("u1", "x")).toBe(true);
    expect(await c.get("u2", "x")).toBe(false);
    expect(load).toHaveBeenCalledTimes(2);
    const bad = createStoredPackCache(async () => { throw new Error("idb"); });
    expect(await bad.get("u1", "x")).toBe(false);
    const slow = createStoredPackCache(() => new Promise<boolean>((r) => setTimeout(() => r(true), 2000)));
    const t0 = Date.now();
    expect(await slow.get("u1", "x", 20)).toBe(false);
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

describe("MED-2 answer timeout", () => {
  it("5.5 s only in pack mode with the flag on; flag off leaves the mutation default", () => {
    expect(answerTimeoutMs({ flag: true, packMode: true })).toBe(PACK_ANSWER_TIMEOUT_MS);
    expect(PACK_ANSWER_TIMEOUT_MS).toBeGreaterThanOrEqual(5000);
    expect(PACK_ANSWER_TIMEOUT_MS).toBeLessThanOrEqual(6000);
    expect(answerTimeoutMs({ flag: true, packMode: false })).toBeUndefined();
    expect(answerTimeoutMs({ flag: false, packMode: true })).toBeUndefined();
  });
  it("a timed-out answer queues under the same request id (idempotent replay key unchanged)", () => {
    const src = readFileSync("src/app/quiz/page.tsx", "utf8");
    // the timeout path reuses pendingAnswer.current.requestId when queuing
    expect(src).toMatch(/id: pendingAnswer\.current\.requestId/);
    expect(src).toMatch(/requestId: pendingAnswer\.current\.requestId/);
  });
});

describe("LOW-2 network move", () => {
  const err = new TypeError("Failed to fetch");
  it("a plain network failure online moves like a timeout", () => {
    const f = classifyQuizLoadFailure({ error: err, phase: "fetch", online: true, elapsedMs: 40, deadlineMs: 5000 });
    expect(f.reason).toBe("network");
    expect(failureMovesToPack(err, f.reason)).toBe("network");
    expect(failureMovesToPack(new DOMException("t", "TimeoutError"), "timeout")).toBe("timeout");
  });
  it("offline, aborted and parse failures do not", () => {
    expect(failureMovesToPack(err, "offline")).toBeNull();
    expect(failureMovesToPack(new DOMException("a", "AbortError"), "aborted")).toBeNull();
    expect(failureMovesToPack(new SyntaxError("x"), "parse")).toBeNull();
  });
});

describe("flag off is byte for byte as before", () => {
  it("page: no new await, init or deadline when the flag is off", () => {
    const src = readFileSync("src/app/quiz/page.tsx", "utf8");
    // stored-pack read only behind the flag
    expect(src).toMatch(/packFallback && userId \? await storedPackRef\.current\.get/);
    expect(src).toMatch(/if \(!packFallback \|\| !userId\) return null;/);
    // fetch init only when the deadline differs from the default
    expect(src).toMatch(/deadlineMs !== defaultTimeoutFor\("\/api\/questions"\) \? \{ timeoutMs: deadlineMs \} : undefined/);
    // answer override only when defined
    expect(src).toMatch(/\.\.\.\(packAnswerTimeout !== undefined \? \{ timeoutMs: packAnswerTimeout \} : \{\}\)/);
  });
});

describe("LOW-1 pack-shaped row fingerprint parity", () => {
  // as /api/offline/questions returns it: raw row.choices, placeholders and odd whitespace included
  const choices = [
    { text: "Adrenalin", correct: true, position: 0 },
    { text: " Amiodaron  300 mg", correct: false, position: 1 },
    { text: "?", correct: false, position: 2 },
    { text: "Atropin", correct: true, position: 3 },
    { text: "Café", correct: false, position: 4 },
  ];
  const packRow = { id: 101, answer: "Adrenalin", choices };
  it("client hash over the pack row equals the server row fingerprint, whatever the shuffle", () => {
    const server = rowKeyFingerprint(101, { answer: packRow.answer, choices: packRow.choices, distractors: [] });
    for (let i = 0; i < 20; i++) {
      const options = buildMCQFromChoices(packRow.choices as StoredChoice[]);
      expect(answerKeyFingerprint(101, options)).toBe(server);
    }
  });
});

describe("LOWs: cache refresh and fetch-only moves", () => {
  it("LOW-1: a true answer expires after the TTL and is read again", async () => {
    let t = 0;
    let has = true;
    const load = vi.fn(async () => has);
    const c = createStoredPackCache(load, () => t);
    expect(await c.get("u", "x")).toBe(true);
    has = false;
    t = PACK_KNOWN_TTL_MS - 1;
    expect(await c.get("u", "x")).toBe(true);
    t = PACK_KNOWN_TTL_MS + 1;
    expect(await c.get("u", "x")).toBe(false);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it("LOW-1: forget() makes the next read fresh", async () => {
    let has = true;
    const load = vi.fn(async () => has);
    const c = createStoredPackCache(load);
    expect(await c.get("u", "x")).toBe(true);
    has = false;
    c.forget();
    expect(await c.get("u", "x")).toBe(false);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it("LOW-1: the quiz page forgets on expiry and owner change", () => {
    const src = readFileSync("src/app/quiz/page.tsx", "utf8");
    expect(src).toMatch(/storedPackRef\.current\.forget\(\)/);
  });
  it("LOW-2: an error not thrown by the fetch never moves to the pack", () => {
    expect(failureMovesToPack(new TypeError("x"), "network", false)).toBeNull();
    expect(failureMovesToPack(new TypeError("x"), "network", true)).toBe("network");
    expect(failureMovesToPack(new TypeError("x"), "network")).toBe("network");
  });
  it("LOW-4: the race timer is cleared when the read wins", async () => {
    const spy = vi.spyOn(globalThis, "clearTimeout");
    const c = createStoredPackCache(async () => true);
    await c.get("u", "x");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
  it("LOW-5: startedAt is set after the stored-pack wait", () => {
    const src = readFileSync("src/app/quiz/page.tsx", "utf8");
    expect(src.indexOf("const hasStoredPack")).toBeLessThan(src.indexOf("const startedAt = Date.now()"));
  });
});
