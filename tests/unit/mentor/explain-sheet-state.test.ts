// a-explain-button-u2u4-1214, U3 (SPEC R15, R16, R18): the sheet's request fields, the fresh conversation
// rule and which learners see the credits panel. The pure rules live in explain-sheet-state.ts.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildChatRequest } from "@/components/mentor/chat-state";
import { explainPanelKind, isFlagOffFallback, lastCachedQuestionId, mentorStorageKeys, questionTurnFields, sheetStartsFresh } from "@/components/mentor/explain-sheet-state";
import { parseChatRequest } from "@/lib/mentor/guard";
import type { MentorUsageResponse } from "@/lib/mentor/contract";

const REQ_ID = "55555555-5555-4555-8555-555555555555";
const base = { text: "Was wird in dieser Frage gefragt?", lang: "de" as const, clientRequestId: REQ_ID, entry: "question" as const };

describe("R15 request fields (the exact U1 contract)", () => {
  it("before answering: explain, question id, answered false, explain_action question, entry question, no chosen option, no outcome", () => {
    const fields = questionTurnFields({ moment: "before_answer", mode: "explain", questionId: 42 });
    expect(fields).toEqual({ answered: false, explainAction: "question", selectedOptionText: undefined });
    const req = buildChatRequest({ ...base, mode: "explain", questionId: 42, answered: true, selectedOptionText: "Lithium", ...fields! });
    expect(req).toMatchObject({ mode: "explain", question_id: 42, answered: false, explain_action: "question", entry: "question" });
    expect(Object.keys(req)).not.toContain("selected_option_text");
    expect(Object.keys(req)).not.toContain("was_correct");
    expect(Object.keys(req)).not.toContain("hint_count");
    const parsed = parseChatRequest(req);
    expect(parsed.ok).toBe(true);
  });
  it("after answering: as today, answered true with the chosen text, no explain_action", () => {
    expect(questionTurnFields({ moment: "after_answer", mode: "explain", questionId: 42 })).toBeNull();
    const req = buildChatRequest({ ...base, mode: "explain", questionId: 42, answered: true, selectedOptionText: "Lithium" });
    expect(req).toMatchObject({ answered: true, selected_option_text: "Lithium" });
    expect(Object.keys(req)).not.toContain("explain_action");
    expect(parseChatRequest(req).ok).toBe(true);
  });
  it("every explain turn of a pre-answer sheet carries the action, a detached or hint turn does not", () => {
    expect(questionTurnFields({ moment: "before_answer", mode: "facts", questionId: 42 })).toBeNull();
    expect(questionTurnFields({ moment: "before_answer", mode: "explain", questionId: undefined })).toBeNull();
    expect(questionTurnFields({ moment: "before_answer", mode: "explain", questionId: 42, explainAction: "hint" })).toBeNull();
    expect(questionTurnFields({ moment: undefined, mode: "explain", questionId: 42 })).toBeNull();
  });
  it("a request the sheet builds with a chosen option or outcome would be a 400 (the sheet never sends them)", () => {
    const bad = { ...buildChatRequest({ ...base, mode: "explain", questionId: 42, answered: false, explainAction: "question" }), selected_option_text: "Lithium" };
    expect(parseChatRequest(bad).ok).toBe(false);
  });
});

describe("R16 fresh conversation (the client half of leak path c)", () => {
  it("a pre-answer open always starts fresh, whatever the cache holds", () => {
    for (const cachedLastQuestionId of [undefined, null, 42, 7]) {
      expect(sheetStartsFresh({ moment: "before_answer", questionId: 42, cachedLastQuestionId })).toBe(true);
    }
  });
  it("an open after answering continues only the thread of the same question", () => {
    expect(sheetStartsFresh({ moment: "after_answer", questionId: 42, cachedLastQuestionId: 42 })).toBe(false);
    expect(sheetStartsFresh({ moment: "after_answer", questionId: 42, cachedLastQuestionId: 7 })).toBe(true);
    expect(sheetStartsFresh({ moment: "after_answer", questionId: 42, cachedLastQuestionId: undefined })).toBe(true);
  });
  it("reads the question id of the last user request in a cached thread", () => {
    const req = (id?: number) => ({ client_request_id: REQ_ID, message: "x", lang: "de", mode: "explain", ...(id ? { question_id: id } : {}) });
    const messages = [
      { id: "u1", role: "user", text: "a", request: req(7) },
      { id: "a1", role: "assistant", status: "done", text: "" },
      { id: "u2", role: "user", text: "b", request: req(42) },
      { id: "a2", role: "assistant", status: "done", text: "" },
    ];
    expect(lastCachedQuestionId(messages as never)).toBe(42);
    expect(lastCachedQuestionId([{ id: "u", role: "user", text: "a" }] as never)).toBeUndefined();
    expect(lastCachedQuestionId([] as never)).toBeUndefined();
  });
});

describe("R18 which learner sees the credits panel", () => {
  const usage = (p: Partial<MentorUsageResponse>): MentorUsageResponse => ({ state: "ok", credits_left: 10, messages_left_estimate: 10, next_expiry: null, sources: ["trial"], subscriptions: [], can_buy: true, ...p } as MentorUsageResponse);
  it("state none and a disabled account get the panel", () => {
    expect(explainPanelKind("ready", usage({ state: "none", credits_left: 0, sources: ["none"] }))).toBe("none");
    expect(explainPanelKind("disabled")).toBe("disabled");
  });
  it("a free learner at zero gets free_used; a paid one at zero keeps today's exhausted screen", () => {
    expect(explainPanelKind("ready", usage({ state: "exhausted", credits_left: 0, sources: ["none"], source_package: "welcome_taste" }))).toBe("free_used");
    expect(explainPanelKind("ready", usage({ state: "exhausted", credits_left: 0, sources: ["none"] }))).toBe("free_used");
    expect(explainPanelKind("ready", usage({ state: "exhausted", credits_left: 0, sources: ["pro_included"] }))).toBeNull();
    expect(explainPanelKind("ready", usage({ state: "exhausted", credits_left: 0, sources: ["package"], source_package: "mentor_basis" }))).toBeNull();
    expect(explainPanelKind("ready", usage({ state: "exhausted", credits_left: 0, subscriptions: [{ package_id: "mentor_plus", renews: true }] }))).toBeNull();
  });
  it("credits, resting, loading, error and sign in keep today's screens", () => {
    expect(explainPanelKind("ready", usage({ state: "ok" }))).toBeNull();
    expect(explainPanelKind("ready", usage({ state: "low" }))).toBeNull();
    expect(explainPanelKind("ready", usage({ state: "resting", credits_left: 0 }))).toBeNull();
    for (const status of ["loading", "error", "signin"] as const) expect(explainPanelKind(status)).toBeNull();
  });
});

describe("R16 wiring in the chat screen", () => {
  const src = readFileSync("src/components/mentor/MentorChatScreen.tsx", "utf8");
  it("the restore effect asks sheetStartsFresh, drops the cached thread and never fetches an older history for a fresh sheet", () => {
    expect(src).toContain("sheetStartsFresh({ moment: sheetRef.current.moment");
    expect(src).toMatch(/if \(freshSheet\) cached = null;/);
    expect(src).toMatch(/if \(freshSheet && !\(state\.conversationId \?\? cached\?\.conversationId\)\) return;/);
  });
  it("every sheet turn is built through questionTurnFields, and a 400 on a question turn falls back", () => {
    expect(src).toContain("...(qTurn ?? {}),");
    expect(src).toMatch(/isFlagOffFallback\(res\) && req\.explain_action === "question"/);
  });
});

describe("L2: the full-page fallback only for the flag-off 400", () => {
  it("falls back for a bare invalid_input on a question turn, never when a reason is set", () => {
    expect(isFlagOffFallback({ error: "invalid_input" })).toBe(true);
    expect(isFlagOffFallback({ error: "invalid_input", reason: "question_access" })).toBe(false);
    expect(isFlagOffFallback({ error: "invalid_input", reason: "facts_only" })).toBe(false);
    expect(isFlagOffFallback({ error: "credits_required" })).toBe(false);
    expect(isFlagOffFallback({ error: "network" })).toBe(false);
  });
  it("the screen routes the fallback decision through isFlagOffFallback", () => {
    const src = readFileSync("src/components/mentor/MentorChatScreen.tsx", "utf8");
    expect(src).toMatch(/!res\.ok && isFlagOffFallback\(res\) && req\.explain_action === "question"/);
  });
});

describe("L3: the sheet never touches the /mentor page's chat or draft", () => {
  it("the page keeps its keys; the sheet has its own chat key and no draft key", () => {
    expect(mentorStorageKeys("u1", false)).toEqual({ chat: "medpruef_mentor_u1_chat", draft: "medpruef_mentor_u1_draft" });
    const sheet = mentorStorageKeys("u1", true);
    expect(sheet.chat).toBe("medpruef_mentor_sheet_u1_chat");
    expect(sheet.chat).not.toBe(mentorStorageKeys("u1", false).chat);
    expect(sheet.draft).toBeNull();
  });
  it("the screen reads and writes the draft only through the keys helper (null in the sheet)", () => {
    const src = readFileSync("src/components/mentor/MentorChatScreen.tsx", "utf8");
    expect(src).not.toMatch(/setItem\(`\$\{key\}_draft`/);
    expect(src).not.toMatch(/getItem\(`\$\{key\}_draft`/);
    expect(src).toMatch(/if \(keys\.draft\) sessionStorage\.setItem\(keys\.draft, draft\)/);
  });
});

describe("L5: the sheet dialog is named after what it does", () => {
  it("aria-label uses explain_cta, not the back label", () => {
    const src = readFileSync("src/components/mentor/ExplainSheet.tsx", "utf8");
    expect(src).toContain('const dialogLabel = entryT("explain_cta", entryLang(lang));');
    expect(src).toContain("aria-label={dialogLabel}");
  });
});
