/**
 * a-self-grade-followup-1123: MED-1 (strip line), MED-2 (one requestId per card
 * across self-grade retries), LOW-2 (admin label).
 */
import { describe, expect, it, vi } from "vitest";
import { hideUnscoredStrip, selfGradeLabel, selfGradeRequestId, submitSelfGrade, type SelfGradeDeps } from "@/lib/openAnswerSelfGrade";
import { answerKeyFingerprint } from "@/lib/answer-key-fingerprint";
import { readFileSync } from "node:fs";

const base = { isOpenAnswer: true, selfGradeOffered: true, selfGradeDone: false, queued: false, pending: false };

describe("MED-1 strip message", () => {
  it("offered and not yet tapped: the unscored line stays", () => expect(hideUnscoredStrip(base)).toBe(false));
  it("tapped and saved: the strip is gone", () => expect(hideUnscoredStrip({ ...base, selfGradeDone: true })).toBe(true));
  it("tapped but queued or pending: the strip stays for its own message", () => {
    expect(hideUnscoredStrip({ ...base, selfGradeDone: true, queued: true })).toBe(false);
    expect(hideUnscoredStrip({ ...base, selfGradeDone: true, pending: true })).toBe(false);
  });
  it("flag off (not offered): unchanged, never hidden", () => {
    expect(hideUnscoredStrip({ ...base, selfGradeOffered: false, selfGradeDone: true })).toBe(false);
  });
  it("a normal MCQ card is never hidden by it", () => {
    expect(hideUnscoredStrip({ ...base, isOpenAnswer: false, selfGradeDone: true })).toBe(false);
  });
  it("QuestionCard routes the strip through the helper", () => {
    expect(readFileSync("src/components/QuestionCard.tsx", "utf8")).toContain("hideUnscoredStrip({ isOpenAnswer, selfGradeOffered: !!onSelfGrade, selfGradeDone, queued, pending })");
  });
});

describe("MED-2 one requestId per card", () => {
  it("repeats the id for the same card, mints a new one for the next, and a reset mints again", () => {
    const holder = { current: null as { questionId: number; id: string } | null };
    let n = 0;
    const mint = () => `id-${++n}`;
    expect(selfGradeRequestId(holder, 7, mint)).toBe("id-1");
    expect(selfGradeRequestId(holder, 7, mint)).toBe("id-1");
    expect(selfGradeRequestId(holder, 8, mint)).toBe("id-2");
    holder.current = null;
    expect(selfGradeRequestId(holder, 8, mint)).toBe("id-3");
  });
  it("a retap after an unreadable 200 posts the same requestId twice", async () => {
    const holder = { current: null as { questionId: number; id: string } | null };
    const posts: Record<string, unknown>[] = [];
    const deps: SelfGradeDeps = {
      online: true,
      post: async (body) => { posts.push(body); return { status: 200, ok: true, json: async () => { throw new Error("mangled"); } }; },
      queue: vi.fn(),
      isRetryable: () => false,
    };
    const run = () => submitSelfGrade({ userId: "u1", requestId: selfGradeRequestId(holder, 110753), questionId: 110753, known: true, timeSpentMs: 1, keyFingerprint: answerKeyFingerprint(110753, null) }, deps);
    expect((await run()).state).toBe("failed");
    expect((await run()).state).toBe("failed");
    expect(posts).toHaveLength(2);
    expect(posts[0].requestId).toBe(posts[1].requestId);
  });
  it("the quiz uses the helper and resets it with the card", () => {
    const src = readFileSync("src/app/quiz/page.tsx", "utf8");
    expect(src).toContain("requestId: selfGradeRequestId(selfGradeRequestRef, question.id)");
    expect(src).toContain("selfGradedRef.current = null; selfGradeRequestRef.current = null; }, [question?.id, advanceNonce]);");
    expect(src).not.toMatch(/handleSelfGrade[\s\S]{0,400}crypto\.randomUUID\(\)/);
  });
});

describe("LOW-2 admin user detail", () => {
  it("labels self: rows and passes other answers through", () => {
    expect(selfGradeLabel("self:known", "en")).toBe("I knew it (self-rated)");
    expect(selfGradeLabel("self:unknown", "en")).toBe("I did not know it (self-rated)");
    expect(selfGradeLabel("Metformin", "en")).toBeNull();
  });
  it("the panel renders the label", () => {
    expect(readFileSync("src/app/admin/users/[id]/_parts/panels.tsx", "utf8")).toContain('selfGradeLabel(a.userAnswer, "en") ?? a.userAnswer');
  });
});
