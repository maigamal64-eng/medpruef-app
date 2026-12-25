/** a-mentor-cut-1228 (T3-06): a question with several right options hands the mentor all of them, and nothing before the answer. */
import { describe, expect, it } from "vitest";
import { createMentorBrain } from "@/lib/mentor/prompt/brain";
import { ctx, fakeDb, makeLoader } from "./helpers";

const row = (right: string[]) => ({
  id: 9000101,
  exam_type: "kenntnispruefung",
  topic: "Innere Medizin",
  question: "Welche Ursachen kommen in Frage?",
  answer: "OPTION_ONE",
  explanation: "EXPLANATION_CANARY",
  choices: ["OPTION_ONE", "OPTION_TWO", "OPTION_THREE"].map((text) => ({ text, correct: right.includes(text) })),
});
const ask = async (right: string[], over: Record<string, unknown>) => {
  const brain = createMentorBrain({ facts: makeLoader(), db: () => fakeDb({ questions: { data: row(right) } }).db });
  const r = await brain.runTool("get_question", { id: 9000101 }, ctx({ mode: "explain", questionId: 9000101, ...over }));
  return { raw: r.content, question: JSON.parse(r.content).question as Record<string, unknown> };
};

describe("get_question, several right options", () => {
  it("answered: the key names every right option", async () => {
    expect((await ask(["OPTION_ONE", "OPTION_TWO"], { answered: true })).question.keyed_answer).toEqual(["OPTION_ONE", "OPTION_TWO"]);
  });
  it("answered, one right option: the same string as before", async () => {
    expect((await ask(["OPTION_ONE"], { answered: true })).question.keyed_answer).toBe("OPTION_ONE");
  });
  it("the solution the learner asked for before answering names every right option too", async () => {
    expect((await ask(["OPTION_ONE", "OPTION_TWO"], { answered: false, explainAction: "solution" })).question.keyed_answer).toEqual(["OPTION_ONE", "OPTION_TWO"]);
  });
  it.each([["hint", undefined], ["hint", "hint"], ["question", "question"]] as const)("not answered (%s, action %s): no key in any form", async (_kind, explainAction) => {
    const many = await ask(["OPTION_ONE", "OPTION_TWO"], { answered: false, explainAction });
    const none = await ask([], { answered: false, explainAction });
    expect(many.raw).toBe(none.raw); // which options are right changes no byte
    expect(many.raw).not.toMatch(/keyed_answer|"correct"|EXPLANATION_CANARY/);
  });
});
