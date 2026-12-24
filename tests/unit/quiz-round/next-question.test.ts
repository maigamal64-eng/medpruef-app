/**
 * Moving on inside a quiz round: the next question is readable at once, a lost
 * connection never reads as "all done", the free wall never reads as a refused
 * answer, and a queued answer counts like a saved one.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { needsReveal, revealQuestion } from "@/app/quiz/_parts/reveal-question";
import { offlinePick, onlineReloadStep } from "@/app/quiz/_parts/offline-round";
import { OFFLINE_STRINGS } from "@/lib/i18n-offline";

const src = readFileSync("src/app/quiz/page.tsx", "utf8");
const between = (from: string, to: string) => {
  const start = src.indexOf(from);
  const end = src.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`marker not found: ${start < 0 ? from : to}`);
  return src.slice(start, end);
};

describe("needsReveal", () => {
  const view = { viewTop: 8, viewBottom: 512 };
  it("moves when the card's top is above the free area or the stem runs below it", () => {
    // 390x664 after "Nächste Frage": stem at [-200, -142].
    expect(needsReveal({ ...view, cardTop: -290, stemBottom: -142 })).toBe(true);
    expect(needsReveal({ ...view, cardTop: 7, stemBottom: 200 })).toBe(true);
    expect(needsReveal({ ...view, cardTop: 420, stemBottom: 560 })).toBe(true);
  });
  it("stays put while the card's top and the stem are readable", () => {
    expect(needsReveal({ ...view, cardTop: 8, stemBottom: 512 })).toBe(false);
    expect(needsReveal({ ...view, cardTop: 280, stemBottom: 376 })).toBe(false);
  });
});

describe("revealQuestion", () => {
  function page(opts: { cardTop: number; stemBottom: number; dialog?: boolean; stem?: boolean }) {
    const card = { getBoundingClientRect: () => ({ top: opts.cardTop }), scrollIntoView: vi.fn() };
    const stem = { closest: () => card, getBoundingClientRect: () => ({ bottom: opts.stemBottom }), focus: vi.fn() };
    const doc = {
      documentElement: {},
      defaultView: { innerHeight: 664, getComputedStyle: () => ({ scrollPaddingTop: "48px", scrollPaddingBottom: "152px" }) },
      querySelector: (selector: string) =>
        selector === "[data-question-heading]" ? (opts.stem === false ? null : stem) : opts.dialog && selector.includes('[role="dialog"]') ? {} : null,
    };
    revealQuestion(doc as unknown as Document);
    return { card, stem };
  }
  it("scrolls the card to its top without animation and focuses the stem without a second scroll", () => {
    const { card, stem } = page({ cardTop: -290, stemBottom: -142 });
    expect(card.scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "instant" });
    expect(stem.focus).toHaveBeenCalledWith({ preventScroll: true });
  });
  it("counts what the sticky bars cover, from the page's scroll padding", () => {
    expect(page({ cardTop: 40, stemBottom: 200 }).card.scrollIntoView).toHaveBeenCalled();
    expect(page({ cardTop: 60, stemBottom: 540 }).card.scrollIntoView).toHaveBeenCalled();
  });
  it("only focuses when the question is already readable", () => {
    const { card, stem } = page({ cardTop: 60, stemBottom: 200 });
    expect(card.scrollIntoView).not.toHaveBeenCalled();
    expect(stem.focus).toHaveBeenCalled();
  });
  it("leaves an open dialog and a page without a question alone", () => {
    const open = page({ cardTop: -290, stemBottom: -142, dialog: true });
    expect(open.card.scrollIntoView).not.toHaveBeenCalled();
    expect(open.stem.focus).not.toHaveBeenCalled();
    expect(page({ cardTop: 0, stemBottom: 0, stem: false }).stem.focus).not.toHaveBeenCalled();
  });
});

describe("a round that goes offline", () => {
  it("names the offline reason when the pack has nothing further, and keeps a question or a reason of its own", () => {
    expect(offlinePick({ error: null }, "offline")).toEqual({ error: "offline" });
    expect(offlinePick({ error: "history" }, "offline")).toEqual({ error: "history" });
    expect(offlinePick({ question: { id: 7 } }, "offline")).toEqual({ question: { id: 7 } });
  });
  const base = { wasOffline: true, isOffline: false, hasQuestion: false, loading: false, loadError: true, finished: false };
  it("loads the next question once when the connection returns", () => {
    expect(onlineReloadStep({ ...base, wasOffline: false, isOffline: true })).toBe("wait");
    expect(onlineReloadStep(base)).toBe("reload");
    // The page stores wasOffline = (step === "wait"): a second failure stays with the learner.
    expect(onlineReloadStep({ ...base, wasOffline: false })).toBe("idle");
  });
  it("waits for a load that is still running and never replaces a shown question or a finished round", () => {
    expect(onlineReloadStep({ ...base, loading: true })).toBe("wait");
    expect(onlineReloadStep({ ...base, hasQuestion: true })).toBe("idle");
    expect(onlineReloadStep({ ...base, finished: true })).toBe("idle");
    expect(onlineReloadStep({ ...base, loadError: false })).toBe("idle");
  });
  it("the line promises the reload, not the end of the bank", () => {
    expect(OFFLINE_STRINGS.quiz_offline_next.de).toContain("sobald Sie wieder online sind");
    expect(OFFLINE_STRINGS.quiz_offline_next.en).toContain("as soon as you are back online");
  });
});

describe("quiz page wiring", () => {
  it("every way on marks the next question for the reveal, the first question never", () => {
    expect(between("const advance = useCallback", "const advanceRef = useRef")).toContain("revealNextRef.current = true;");
    expect(between("const skipReported = useCallback", "const prefetchToken = useRef")).toContain("revealNextRef.current = true;");
    expect(src.match(/revealNextRef\.current = true;/g)).toHaveLength(2);
    expect(src).toContain("useRef(false);\n  useLayoutEffect(() => {\n    if (!revealNextRef.current || loading || !question) return;");
  });
  it("a return online reloads the round's next question, never the linked one again", () => {
    expect(src).toMatch(/useReloadWhenOnline\(\{ isOffline, hasQuestion: question !== null/);
    expect(src).toContain("if (initialQuestionId && !seenIdsRef.current.includes(Number(initialQuestionId))) {");
  });
  it("a mistakes round that runs out after a reload ends with its result, like after Next", () => {
    const load = between("  // The linked question opens the round once", "  }, [config, fetchQuestion, effectiveMode");
    expect(load).toContain("poolRoundOver({ mode: effectiveMode, filter: config.filter, answered: answeredTrailRef.current.length, poolEmpty: poolEmptyRef.current })) setQuizFinished(true);");
  });
  it("moving on drops an older wall, so a failed next load can be retried", () => {
    // The load effect stands still while a wall stands.
    expect(src).toContain("if (walled) { setLoading(false); return; }");
    const advance = between("const advance = useCallback", "const advanceRef = useRef");
    expect(advance.indexOf("setWall(null);")).toBeGreaterThan(0);
    expect(advance.indexOf("setWall(null);")).toBeLessThan(advance.indexOf("if (prefetchPaywall.current) {"));
  });
  it("the offline pick goes through offlinePick", () => {
    expect(between("navigator.onLine === false) {", "const packFallback")).toContain('showPick(offlinePick(pick, to("quiz_offline_next", lang)))');
  });
  it("only a 402 on an answer says the plan does not allow it", () => {
    expect(between("const fetchQuestion = useCallback", "const handleAnswer = useCallback")).not.toContain("setPlanRejected(true)");
    expect(src.match(/setPlanRejected\(true\)/g)).toHaveLength(2);
  });
  it("a held free wall clears the answered question, so the wall card can show", () => {
    expect(between("if (prefetchPaywall.current) {", "} else if (nextQuestion")).toContain("setQuestion(null)");
  });
  it("an answer queued after a network failure takes the same counting path as a saved one", () => {
    const handler = between("const handleAnswer = useCallback", "const handleSelfGrade = useCallback");
    const failed = handler.slice(handler.indexOf("} catch (e) {"), handler.indexOf("if (!data) return;"));
    expect(failed).toContain("data = { saved: false, xp: 0 }");
    // Counted in one place only, after the save settled.
    expect(handler.match(/setQuestionCount\(/g)).toHaveLength(1);
    expect(handler.indexOf("setQuestionCount(")).toBeGreaterThan(handler.indexOf("if (!data) return;"));
    expect(handler.indexOf("writeStudySession(")).toBeGreaterThan(handler.indexOf("if (!data) return;"));
  });
});

describe("closing a round", () => {
  it("leaves nothing of it behind for the next one", () => {
    const restart = between("const restart = () => {", "setConfig(null); // back to setup");
    for (const reset of ["roundRef.current += 1", "offlineServedRef.current = new Set()", "setPartialAnswerCount(0)", "setLoading(false)", "setLoadError(false)"]) expect(restart).toContain(reset);
  });
  it("a load that was still running for it changes nothing", () => {
    const advance = between("const advance = useCallback", "const advanceRef");
    expect(advance).toMatch(/const round = roundRef\.current;\s*fetchQuestion\(\)\.then\(\(q\) => \{\s*if \(round !== roundRef\.current\) return;/);
    const skip = between("const skipReported = useCallback", "const prefetchToken");
    expect(skip).toMatch(/if \(!current\(\)\) return;/);
    const load = between("const fetchQuestion = useCallback", "// Initial question load");
    // Known before the first device read, and asked again after every wait.
    expect(load.indexOf("const closed = ()")).toBeLessThan(load.indexOf("await "));
    expect(load.match(/if \(closed\(\)\) return null;/g)).toHaveLength(9);
    expect(load.indexOf("if (closed()) return { error: null };")).toBeLessThan(load.indexOf("offlineServedRef.current.add"));
    const grade = between("const handleSelfGrade = useCallback", "useEffect(");
    expect(grade.indexOf("if (round !== roundRef.current) return true;")).toBeLessThan(grade.indexOf("setAttemptCount"));
  });
  it("the next round takes nothing over from its kind", () => {
    const restart = between("const restart = () => {", "setConfig(null); // back to setup");
    for (const reset of ["setAutoStarted(false)", "setMistakeOpenEnded(false)", "setMistakeCountKnown(false)"]) expect(restart).toContain(reset);
    // Decided at the start, not from an address that a tap on "Üben" changes.
    expect(src).toContain('const continuousPractice = (autoStarted && !startLimited && effectiveMode === "unseen") || mistakeOpenEnded;');
    expect(between("const resumeSession = useCallback", "const startFresh")).toContain("if (!continuousPractice && resumeOffer.answered.length >= target)");
  });
});
