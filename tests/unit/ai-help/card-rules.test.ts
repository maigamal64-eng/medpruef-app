/** assistant-1225, SPEC section 3: the pure rules of the help on the card, its copy and the footer channel. */
import { describe, expect, it, vi } from "vitest";
import { AI_HELP_LANGS } from "@/lib/ai-help/contract";
import { answerDir, answerLang, cardOutcome, chipLang, doorShape, followUpKinds, learnerLang, panelParts, sheetSelected, stripRows } from "@/components/ai-help/ai-help-rules";
import { AI_HELP_COPY, aiHelpCopy, LANGUAGE_CHIP } from "@/components/ai-help/ai-help-copy";
import { openCardHelp, publishCardHelp, readCardHelp, subscribeCardHelp } from "@/components/ai-help/card-channel";

const OPTIONS = [{ text: "A1", correct: true }, { text: "B1", correct: false }, { text: "C1", correct: true }];
const ONE = [{ text: "Lithium", correct: true }, { text: "Aspirin", correct: false }];

describe("outcome of the card", () => {
  it("wrong, partly, right, and open when nothing was graded", () => {
    expect(cardOutcome(ONE, [1])).toBe("wrong");
    expect(cardOutcome(ONE, [0])).toBe("right");
    expect(cardOutcome(OPTIONS, [0, 1])).toBe("partly");
    expect(cardOutcome(OPTIONS, [0])).toBe("partly");
    expect(cardOutcome(OPTIONS, [0, 2])).toBe("right");
    expect(cardOutcome([], [])).toBe("open");
    expect(cardOutcome(ONE, [])).toBe("open");
  });
});

describe("3.1 the door", () => {
  const base = { card: true, way: "chat", outcome: "wrong", opened: null } as const;
  it("label by outcome; after opening it shows the explanation", () => {
    expect(doorShape(base)).toEqual({ label: "why", dialog: false });
    expect(doorShape({ ...base, outcome: "partly" })).toEqual({ label: "why", dialog: false });
    expect(doorShape({ ...base, outcome: "right" })).toEqual({ label: "brief", dialog: false });
    expect(doorShape({ ...base, outcome: "open" })).toEqual({ label: "brief", dialog: false });
    expect(doorShape({ ...base, opened: "chat" })).toEqual({ label: "show", dialog: false });
  });
  it("credits opens a dialog; confirm the tab", () => {
    expect(doorShape({ ...base, way: "credits" })).toEqual({ label: "why", dialog: true });
    expect(doorShape({ ...base, way: "confirm" })).toEqual({ label: "why", dialog: false });
  });
  it("no door with the switch off or without a way; an explanation already opened stays reachable", () => {
    expect(doorShape({ ...base, card: false })).toBeNull();
    expect(doorShape({ ...base, card: false, opened: "chat" })).toBeNull();
    expect(doorShape({ ...base, way: "none" })).toBeNull();
    expect(doorShape({ ...base, way: "none", opened: "credits" })).toEqual({ label: "show", dialog: true });
  });
});

describe("3.3 the choice strip", () => {
  it("wrong: the choice, then the right one; every chosen option carries its own mark", () => {
    expect(stripRows(ONE, [1])).toEqual({ chosen: [{ text: "Aspirin", correct: false }], right: ["Lithium"] });
    expect(stripRows(OPTIONS, [1, 0])).toEqual({ chosen: [{ text: "A1", correct: true }, { text: "B1", correct: false }], right: ["A1", "C1"] });
  });
  it("right: only the right one; not answered: only the right one; open question: nothing", () => {
    expect(stripRows(ONE, [0])).toEqual({ chosen: [], right: ["Lithium"] });
    expect(stripRows(ONE, [])).toEqual({ chosen: [], right: ["Lithium"] });
    expect(stripRows([], [])).toBeNull();
  });
});

describe("3.3 the language chip", () => {
  it("takes the first known language that differs from the app language: translator, mentor, browser", () => {
    expect(learnerLang(["ar", "ru", "tr-TR"], "de")).toBe("ar");
    expect(learnerLang([null, "ru", "tr-TR"], "de")).toBe("ru");
    expect(learnerLang([undefined, "de", "uk-UA"], "de")).toBe("uk");
    expect(learnerLang(["en", null, "sr-Latn-RS"], "en")).toBe("sr");
    expect(learnerLang(["xx", "", "pl-PL"], "de")).toBeNull();
    expect(learnerLang([null, null, "de-AT"], "de")).toBeNull();
  });
  it("after an answer in the learner's language it offers the way back", () => {
    expect(chipLang("de", "ar", "de")).toBe("ar");
    expect(chipLang("de", "ar", "ar")).toBe("de");
    expect(chipLang("de", null, "de")).toBeNull();
  });
  it("every language has a chip in its own words", () => {
    for (const l of AI_HELP_LANGS) expect(LANGUAGE_CHIP[l].length).toBeGreaterThan(5);
    expect(LANGUAGE_CHIP).toMatchObject({ ar: "بالعربي", ru: "По-русски", uk: "Українською", tr: "Türkçe", en: "In English", fr: "En français", sr: "Na srpskom", de: "Auf Deutsch" });
  });
  it("dir and lang follow the text that came back", () => {
    expect(answerLang("الإجابة دي غلط عشان Lithium بيرفع الـ Kreatinin", "ar", "de")).toBe("ar");
    expect(answerLang("الإجابة دي غلط عشان Lithium بيرفع الكرياتينين", "de", "de")).toBe("ar");
    expect(answerLang("Die Wahl passt nicht.", "ar", "de")).toBe("de");
    expect(answerLang("Ответ неверный.", "ru", "de")).toBe("ru");
    expect(answerDir("ar")).toBe("rtl");
    expect(answerDir("uk")).toBe("ltr");
  });
});

describe("3.3 follow ups", () => {
  it("three one-tap requests; the memory aid only once per language", () => {
    expect(followUpKinds([], "de")).toEqual(["simpler", "memory", "examiner"]);
    expect(followUpKinds([{ kind: "memory", lang: "de" }], "de")).toEqual(["simpler", "examiner"]);
    expect(followUpKinds([{ kind: "memory", lang: "de" }], "ar")).toEqual(["simpler", "memory", "examiner"]);
  });
});

describe("3.4 and 3.5 what the tab shows without Pro", () => {
  it("credits: stored text or the honest line, and the mentor sheet", () => {
    expect(panelParts("credits", true)).toEqual({ confirm: false, honest: false, offer: "sheet" });
    expect(panelParts("credits", false)).toEqual({ confirm: false, honest: true, offer: "sheet" });
  });
  it("confirm: the mail line and nothing to sell; none: one link to Pro only without a text", () => {
    expect(panelParts("confirm", false)).toEqual({ confirm: true, honest: true, offer: null });
    expect(panelParts("confirm", true)).toEqual({ confirm: true, honest: false, offer: null });
    expect(panelParts("none", true)).toEqual({ confirm: false, honest: false, offer: null });
    expect(panelParts("none", false)).toEqual({ confirm: false, honest: true, offer: "plans" });
  });
  it("the sheet takes the chosen texts joined, and none when the server would refuse the length", () => {
    expect(sheetSelected(["A1", "B1"])).toBe("A1; B1");
    expect(sheetSelected([])).toBeUndefined();
    expect(sheetSelected(["x".repeat(301)])).toBeUndefined();
  });
});

describe("section 8, copy", () => {
  const flat = (o: object): string[] => Object.values(o).flatMap((v) => (typeof v === "string" ? [v] : flat(v as object)));
  it("German and English have the same keys, no dash, no exclamation mark, no du, no free", () => {
    expect(Object.keys(AI_HELP_COPY.de)).toEqual(Object.keys(AI_HELP_COPY.en));
    for (const s of [...flat(AI_HELP_COPY.de), ...flat(AI_HELP_COPY.en), ...Object.values(LANGUAGE_CHIP)]) {
      expect(s, s).not.toMatch(/[‐‒–—―!]/);
      expect(s, s).not.toMatch(/\b(?:du|dich|dir|dein\w*|kostenlos\w*|free)\b/i);
    }
  });
  it("the spec's words", () => {
    const de = aiHelpCopy("de"), en = aiHelpCopy("en");
    expect([de.doorWhy, de.doorBrief, de.doorShow]).toEqual(["Warum falsch?", "Kurz erklären", "Erklärung zeigen"]);
    expect([en.doorWhy, en.doorBrief, en.doorShow]).toEqual(["Why wrong?", "Explain briefly", "Show explanation"]);
    expect([de.yourChoice, de.correct, de.comparing, de.slow]).toEqual(["Ihre Wahl:", "Richtig:", "Ihre Antwort wird mit der richtigen verglichen", "Dauert etwas länger"]);
    expect([de.helped, de.thanks, de.simpler, de.memory, de.examiner]).toEqual(["Hat das geholfen?", "Danke", "Einfacher erklären", "Merksatz", "Was könnte als Nächstes gefragt werden?"]);
    expect([de.askMentor, de.aboutPro]).toEqual(["Vom KI-Mentor erklären lassen", "Mehr über Pro"]);
    expect(aiHelpCopy("ru")).toBe(en);
  });
  it("a door's spoken name starts with the words on it", () => {
    for (const c of [AI_HELP_COPY.de, AI_HELP_COPY.en]) {
      expect(c.doorWhyAria.startsWith(c.doorWhy)).toBe(true);
      expect(c.doorBriefAria.startsWith(c.doorBrief)).toBe(true);
      expect(c.doorShow.toLowerCase()).toContain(c.doorShowShort.toLowerCase());
    }
  });
});

describe("the footer opens the tab inside the card", () => {
  it("publishes one card, tells subscribers, opens only the same question and cleans up only itself", () => {
    const heard = vi.fn(), open = vi.fn(), other = vi.fn();
    const stop = subscribeCardHelp(heard);
    const leave = publishCardHelp({ questionId: 1, outcome: "wrong", opened: null, open });
    expect(readCardHelp()?.questionId).toBe(1);
    expect(heard).toHaveBeenCalledTimes(1);
    openCardHelp(2);
    expect(open).not.toHaveBeenCalled();
    openCardHelp(1);
    expect(open).toHaveBeenCalledTimes(1);
    const leaveSecond = publishCardHelp({ questionId: 2, outcome: "right", opened: null, open: other });
    leave();
    expect(readCardHelp()?.questionId).toBe(2);
    leaveSecond();
    expect(readCardHelp()).toBeNull();
    stop();
    openCardHelp(2);
    expect(other).not.toHaveBeenCalled();
  });
});
