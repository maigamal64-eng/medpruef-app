/**
 * a-open-card-resume: the strip before the tap, the free-questions line, the 401
 * outcome, and the unseen rule that makes a graded card count as seen.
 */
import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readdirSync, readFileSync } from "node:fs";
import { selfGradeUsesFreeQuestion, submitSelfGrade, unscoredStripKey, type SelfGradeDeps } from "@/lib/openAnswerSelfGrade";
import { answerKeyFingerprint } from "@/lib/answer-key-fingerprint";
import { computeFreeAccess, freeSetIds } from "@/lib/free-set";
import { FREE_TIER_QUESTIONS_PER_EXAM } from "@/lib/free-tier";
import { t } from "@/lib/i18n";

// vitest compiles JSX with the classic runtime; the component file relies on Next's automatic one.
(globalThis as { React?: unknown }).React = React;
const { default: OpenAnswerSelfGrade } = await import("@/components/OpenAnswerSelfGrade");

const DASH = /[‐-―−-]/;

describe("the strip before the tap", () => {
  it("says 'not saved yet' only while the buttons are offered", () => {
    expect(unscoredStripKey(true)).toBe("a_open_self_pending");
    expect(unscoredStripKey(false)).toBe("practice_unscored");
  });
  it("has the exact DE and EN text, without a dash", () => {
    expect(t("a_open_self_pending", "de")).toBe("Noch nicht gespeichert. Erst mit „Gewusst“ oder „Nicht gewusst“ merkt sich die App diese Karte.");
    expect(t("a_open_self_pending", "en")).toBe('Not saved yet. The app remembers this card once you tap "I knew it" or "I did not know it".');
    for (const l of ["de", "en"] as const) expect(t("a_open_self_pending", l)).not.toMatch(DASH);
  });
});

describe("the free-questions line", () => {
  const render = (lang: "de" | "en", usesFreeQuestion?: boolean) =>
    renderToStaticMarkup(createElement(OpenAnswerSelfGrade, { lang, onSelfGrade: async () => true, usesFreeQuestion })).replace(/&quot;/g, '"');
  const n = FREE_TIER_QUESTIONS_PER_EXAM;
  it("a free learner sees it before the tap with the real number, DE and EN", () => {
    expect(render("de", true)).toContain(`Mit „Gewusst“ oder „Nicht gewusst“ zählt diese Karte zu Ihren ${n} kostenlosen Fragen.`);
    expect(render("en", true)).toContain(`Once you tap "I knew it" or "I did not know it", this card counts toward your ${n} free questions.`);
  });
  it("is absent when the prop is false or missing (Pro)", () => {
    for (const html of [render("de", false), render("en", false), render("de"), render("en")]) expect(html).not.toContain("data-self-grade-free-note");
  });
  it("keeps the number out of the text and has no dash", () => {
    for (const l of ["de", "en"] as const) {
      expect(t("a_open_self_free_note", l)).toContain("{n}");
      expect(t("a_open_self_free_note", l)).not.toMatch(/\d/);
      expect(t("a_open_self_free_note", l)).not.toMatch(DASH);
    }
  });
  it("shows for a new card of a learner behind the free wall, never for Pro or a trial", () => {
    const card = { mode: "unseen", linkedQuestionId: null, questionId: 7 };
    for (const audience of ["free", "lapsed", "guest"] as const) expect(selfGradeUsesFreeQuestion({ ...card, audience })).toBe(true);
    for (const audience of ["pro", "trial"] as const) expect(selfGradeUsesFreeQuestion({ ...card, audience })).toBe(false);
  });
  it("hides where the card may have been graded before: other modes and a linked card", () => {
    for (const mode of ["all", "wrong", "review"]) expect(selfGradeUsesFreeQuestion({ audience: "free", mode, linkedQuestionId: null, questionId: 7 })).toBe(false);
    expect(selfGradeUsesFreeQuestion({ audience: "free", mode: "unseen", linkedQuestionId: "7", questionId: 7 })).toBe(false);
    expect(selfGradeUsesFreeQuestion({ audience: "free", mode: "unseen", linkedQuestionId: "7", questionId: 8 })).toBe(true);
  });
  it("why it hides there: a second grade of the same card does not count again", () => {
    const [a, b] = freeSetIds("pharma");
    const count = (answered: number[]) => computeFreeAccess({ exam: "pharma", answered, signedIn: true, enforced: true, examAnswered: new Set(answered).size }).counted;
    expect(count([a])).toBe(1);
    expect(count([a, a])).toBe(1);
    expect(count([a, a, b])).toBe(2);
  });
});

describe("submitSelfGrade outcomes", () => {
  const args = { userId: "u1", requestId: "00000000-0000-4000-8000-000000000009", questionId: 110753, known: true, timeSpentMs: 1, keyFingerprint: answerKeyFingerprint(110753, null) };
  const deps = (status: number, online = true): SelfGradeDeps => ({
    online,
    post: async () => ({ status, ok: status < 300, json: async () => ({}) }),
    queue: vi.fn(async () => "id"),
    isRetryable: (s) => s === null || s >= 500,
  });
  it("a 401 is queued and says the sign-in ran out", async () => {
    const d = deps(401);
    expect(await submitSelfGrade(args, d)).toEqual({ state: "queued", serverQueued: false, authExpired: true });
    expect(d.queue).toHaveBeenCalledTimes(1);
  });
  it("offline and 503 are unchanged", async () => {
    expect(await submitSelfGrade(args, deps(200, false))).toEqual({ state: "queued", serverQueued: false });
    expect(await submitSelfGrade(args, deps(503))).toEqual({ state: "queued", serverQueued: true });
  });
});

describe("quiz and card wiring", () => {
  const quiz = readFileSync("src/app/quiz/page.tsx", "utf8");
  const card = readFileSync("src/components/QuestionCard.tsx", "utf8");
  it("a grade that was never sent is not reported as saved; a 401 asks for the sign-in", () => {
    expect(quiz).toContain("if (!question || !answered) return false;");
    expect(quiz).toContain("if (selfGradedRef.current === question.id) return true;");
    expect(quiz).toContain("if (outcome.authExpired) setAnswerAuthExpired(true);");
  });
  it("a late result never marks the next card, and an untapped card is never shown as queued", () => {
    expect(quiz).toContain("const sameCard = selfGradeRequestRef.current === sentFor;");
    expect(quiz).toContain("if (sameCard) setAnswerQueuedOffline(true);");
    expect(card).toContain("const untapped = isOpenAnswer && !!onSelfGrade && !selfGradeDone;");
    expect(card).toContain("const queued = !untapped && (");
  });
  it("the card picks its strip line through the helper", () => {
    expect(card).toContain("t(unscoredStripKey(!!onSelfGrade), lang)");
  });
});

describe("the unseen rule in the newest get_study_question_ids", () => {
  const dir = "supabase/migrations";
  const newest = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()
    .filter((f) => /CREATE (OR REPLACE )?FUNCTION public\.get_study_question_ids\(/.test(readFileSync(`${dir}/${f}`, "utf8"))).pop()!;
  const sql = readFileSync(`${dir}/${newest}`, "utf8");
  const start = sql.search(/CREATE (OR REPLACE )?FUNCTION public\.get_study_question_ids\(/);
  const tag = /AS (\$\w*\$)/.exec(sql.slice(start))![1];
  const from = sql.indexOf(tag, start) + tag.length;
  const body = sql.slice(from, sql.indexOf(tag, from));
  const unseen = body.split(/(?=\b(?:ELS)?IF p_mode = ')/).filter((part) => /^(?:ELS)?IF p_mode = 'unseen'/.test(part));
  it("every unseen branch excludes any answered id and never looks at the answer text", () => {
    expect(unseen.length).toBeGreaterThan(0);
    for (const branch of unseen) {
      const reads = branch.match(/FROM questions q\b/g) ?? [];
      const excludes = branch.match(/AND NOT EXISTS \(SELECT 1 FROM answer_history ah WHERE ah\.user_id = p_user_id AND ah\.question_id = q\.id\)/g) ?? [];
      expect(reads.length).toBeGreaterThan(0);
      expect(excludes.length).toBe(reads.length);
      expect(branch).not.toContain("user_answer");
    }
  });
});
