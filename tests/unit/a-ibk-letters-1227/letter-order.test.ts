import { afterEach, describe, expect, it, vi } from "vitest";
import { buildMCQFromChoices, explanationNamesLetters, type StoredChoice } from "@/lib/mcq";

const choices = (texts: string[], right = 0): StoredChoice[] =>
  texts.map((text, position) => ({ text, position, correct: position === right }));
const texts = (o: { text: string }[]) => o.map((x) => x.text);
const five = choices(["45 %", "35 %", "5 %", "25 %", "15 %"], 3);

afterEach(() => vi.restoreAllMocks());

describe("explanations that name an option by its letter", () => {
  it.each([
    "Pilze (Option D) sind anders assoziiert.",
    "wie in den Optionen C und E",
    "Ein tunnelierter ZVK (Antwort A) wird selten verwendet.",
    "Aussage B stimmt ebenfalls.",
    "Falsch ist Antwortmöglichkeit C.",
    "Richtig ist Option A",
  ])("sees the letter in: %s", (e) => expect(explanationNamesLetters(e)).toBe(true));

  it.each([
    "Hepatitis B ist wahrscheinlich.",
    "Vitamin D und Option „Pilze“ passen nicht.",
    "Die Antwort Adrenalin ist richtig.",
    "Optionen Benzodiazepine und Antipsychotika",
    "",
    null,
    undefined,
  ])("does not see one in: %s", (e) => expect(explanationNamesLetters(e)).toBe(false));

  it("keeps the stored order while the letters are named", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    expect(texts(buildMCQFromChoices(five, "Eine Prävalenz von 45 % (Option A) ist zu hoch."))).toEqual(texts(five));
  });

  it("shuffles every other question as before", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    for (const e of ["25 % der Betroffenen sprechen nicht an.", undefined]) {
      const out = buildMCQFromChoices(five, e);
      expect(texts(out)).not.toEqual(texts(five));
      expect([...texts(out)].sort()).toEqual([...texts(five)].sort());
      expect(out.find((o) => o.correct)?.text).toBe("25 %");
    }
  });

  it("keeps the order when only the last options are hidden, not when one in the middle is", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    expect(texts(buildMCQFromChoices(choices(["a1", "b1", "c1", "-"]), "Option B ist falsch."))).toEqual(["a1", "b1", "c1"]);
    expect(texts(buildMCQFromChoices(choices(["a1", "-", "c1", "d1"]), "Option C ist falsch."))).not.toEqual(["a1", "c1", "d1"]);
  });
});
