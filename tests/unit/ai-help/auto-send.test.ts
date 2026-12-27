/** assistant-1225, SPEC 3.4: the prepared question goes out by itself only after the answer, once, with credits. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { autoSendDecision, cachedSheetQuestion, sheetChoice, sheetStartsFresh, type AutoSendInput } from "@/components/mentor/explain-sheet-state";
import { CRISIS_REPLY } from "@/lib/mentor/crisis-reply";
import type { ChatMsg } from "@/components/mentor/chat-state";

const MSG = "Warum ist meine Antwort falsch?";
const base: AutoSendInput = { autoSend: true, moment: "after_answer", ready: true, canWrite: true, busy: false, mode: "explain", questionId: 42, message: MSG, messages: [] };
const user = (text: string, question_id: number): ChatMsg => ({ id: text, role: "user", text, request: { message: text, lang: "de", mode: "explain", client_request_id: "x", question_id } });
const done: ChatMsg = { id: "a", role: "assistant", status: "done", text: "Weil." };

describe("autoSend", () => {
  it("off or absent, or before the answer: never", () => {
    expect(autoSendDecision({ ...base, autoSend: undefined })).toBe("skip");
    expect(autoSendDecision({ ...base, autoSend: false })).toBe("skip");
    expect(autoSendDecision({ ...base, moment: "before_answer" })).toBe("skip");
    expect(autoSendDecision({ ...base, moment: undefined })).toBe("skip");
  });
  it("waits for the balance and for a running turn, then sends", () => {
    expect(autoSendDecision({ ...base, ready: false })).toBe("wait");
    expect(autoSendDecision({ ...base, ready: false, canWrite: false })).toBe("wait");
    expect(autoSendDecision({ ...base, busy: true })).toBe("wait");
    expect(autoSendDecision(base)).toBe("send");
  });
  it("a balance that does not allow writing ends it: no surprise charge later", () => {
    expect(autoSendDecision({ ...base, canWrite: false })).toBe("skip");
  });
  it("only a question in explain mode with a prepared message", () => {
    expect(autoSendDecision({ ...base, mode: "facts" })).toBe("skip");
    expect(autoSendDecision({ ...base, questionId: undefined })).toBe("skip");
    expect(autoSendDecision({ ...base, message: "  " })).toBe("skip");
  });
  it("into an empty thread or the thread of this question, and never the same question twice", () => {
    expect(autoSendDecision({ ...base, messages: [user("Was wird gefragt?", 42), done] })).toBe("send");
    expect(autoSendDecision({ ...base, messages: [user("Andere", 7), done] })).toBe("skip");
    // A thread read back from the server carries no request; the sheet only ever restores this question's own.
    expect(autoSendDecision({ ...base, messages: [{ id: "u", role: "user", text: "Was wird gefragt?" }, done] })).toBe("send");
    expect(autoSendDecision({ ...base, messages: [user(MSG, 42), done, user("Und jetzt?", 42), done] })).toBe("asked");
  });
  it("a question that went out before is not sent again, also when its messages are gone, and is known before the balance is", () => {
    expect(autoSendDecision({ ...base, asked: true })).toBe("asked");
    expect(autoSendDecision({ ...base, asked: true, ready: false })).toBe("asked");
    expect(autoSendDecision({ ...base, asked: true, moment: "before_answer" })).toBe("skip");
  });
  it("never by itself into a thread that holds a crisis reply, live or read back from the server", () => {
    const live: ChatMsg = { id: "a", role: "assistant", status: "done", text: "", final: { answer_blocks: [{ text: CRISIS_REPLY.en, fact_ids: [] }] } as never };
    const readBack: ChatMsg = { id: "a", role: "assistant", status: "done", text: CRISIS_REPLY.de };
    for (const reply of [live, readBack]) {
      expect(autoSendDecision({ ...base, messages: [user("Ich will nicht mehr leben", 42), reply] })).toBe("skip");
      expect(autoSendDecision({ ...base, messages: [user("Ich will nicht mehr leben", 42), reply, user("Danke", 42), done] })).toBe("skip");
    }
  });
  it("the button before the answer never asks for it", () => {
    expect(readFileSync("src/components/mentor/entries/ExplainQuestionButton.tsx", "utf8")).not.toContain("autoSend");
  });
});

describe("which thread the sheet continues (what the learner then sees and pays: mentor-screen.test.ts)", () => {
  it("the question comes from the last request, else from beside the messages; an empty thread counts once its question was asked", () => {
    expect(cachedSheetQuestion({ messages: [{ id: "u", role: "user", text: MSG }] })).toBeUndefined();
    expect(cachedSheetQuestion({ messages: [user(MSG, 7)], sheetQuestionId: 42 })).toBe(7);
    expect(cachedSheetQuestion({ messages: [], sheetQuestionId: 42 })).toBeUndefined();
    expect(cachedSheetQuestion({ messages: [], sheetQuestionId: 42, sheetAsked: null })).toBeUndefined();
    expect(cachedSheetQuestion({ messages: [], sheetQuestionId: 42, sheetAsked: "B" })).toBe(42);
    expect(cachedSheetQuestion(null)).toBeUndefined();
  });
  it("a thread about another choice is not continued; one without a choice is (it began before the answer)", () => {
    const fresh = (choice: string, cachedChoice?: string) => sheetStartsFresh({ moment: "after_answer", questionId: 42, cachedLastQuestionId: 42, choice, cachedChoice });
    expect(fresh("B", "B")).toBe(false);
    expect(fresh("C", "B")).toBe(true);
    expect(fresh("C", undefined)).toBe(false);
    expect(sheetChoice("C; B")).toBe(sheetChoice("B; C"));
    expect(sheetChoice(undefined)).toBe("");
  });
});
