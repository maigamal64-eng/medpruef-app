/**
 * A grade the server could not take (5xx) for a round that was closed meanwhile: it counts
 * nothing in the next round, but the queue is asked to send it at once, not on the next tab
 * return. Runs the page's own handleSelfGrade with stand-ins for what it closes over.
 */
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

const src = readFileSync("src/app/quiz/page.tsx", "utf8");
const START = "const handleSelfGrade = useCallback(";
const from = src.indexOf(START) + START.length;
const body = src.slice(from, src.indexOf("  }, [question, answered, userId, startTime, config, scope", from)) + "}";
const code = ts.transpileModule(`const run = ${body}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;

async function grade(outcome: Record<string, unknown>, closeMeanwhile: boolean) {
  const roundRef = { current: 0 };
  const calls = { requestAnswerSync: vi.fn(), setAttemptCount: vi.fn(), setAnswerQueuedServer: vi.fn(), writeStudySession: vi.fn() };
  const scope: Record<string, unknown> = {
    question: { id: 7, topic: "Pharmakologie", options: null }, answered: true, userId: "u", startTime: 0, config: { targetCount: 5 },
    roundRef, selfGradedRef: { current: null }, selfGradeRequestRef: { current: null }, answeredTrailRef: { current: [] },
    selfGradeRequestId: () => "r", answerKeyFingerprint: () => "", navigator: { onLine: true },
    submitSelfGrade: async () => { if (closeMeanwhile) roundRef.current += 1; return outcome; },
    ...calls,
  };
  // Everything else the handler touches is a no-op here.
  const names = new Proxy(scope, { has: (_, key) => typeof key === "string" && !["Date", "undefined"].includes(key), get: (o, key) => (typeof key === "symbol" ? undefined : key in o ? o[key] : () => undefined) });
  const run = new Function("names", `with (names) { ${code}; return run; }`)(names) as (known: boolean) => Promise<boolean>;
  return { result: await run(true), ...calls };
}

describe("a grade queued on the server from a closed round", () => {
  it("asks for the sync at once and counts nothing in the next round", async () => {
    const r = await grade({ state: "queued", serverQueued: true }, true);
    expect(r.result).toBe(true);
    expect(r.requestAnswerSync).toHaveBeenCalled();
    for (const untouched of [r.setAttemptCount, r.setAnswerQueuedServer, r.writeStudySession]) expect(untouched).not.toHaveBeenCalled();
  });
  it("asks for nothing when the grade was saved or waits for the connection", async () => {
    expect((await grade({ state: "saved", xp: 2 }, true)).requestAnswerSync).not.toHaveBeenCalled();
    expect((await grade({ state: "queued", serverQueued: false }, true)).requestAnswerSync).not.toHaveBeenCalled();
  });
  it("an open round still counts the grade and asks for the sync", async () => {
    const r = await grade({ state: "queued", serverQueued: true }, false);
    expect(r.requestAnswerSync).toHaveBeenCalled();
    expect(r.setAttemptCount).toHaveBeenCalledTimes(1);
  });
});
