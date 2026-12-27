/** assistant-1225, SPEC section 5: the starters of the mentor's own page, their mode and what a tap sends. */
import { describe, expect, it } from "vitest";
import { buildChatRequest } from "@/components/mentor/chat-state";
import { mentorEntryHref } from "@/components/mentor/entries/href";
import { parseMentorEntry } from "@/components/mentor/entry";
import { MENTOR_START_COPY, TOPIC_STARTERS, aboutLine, startEntry, startPhase, startersFor } from "@/components/mentor/mentor-start";
import type { AiHelpLastWrong } from "@/lib/ai-help/contract";
import { freeSetIds } from "@/lib/free-set";
import { isMentorClientEvent, mentorEventData } from "@/lib/mentor/telemetry";
import { sanitizeKeywords } from "@/lib/mentor/v2/find-questions";
import { BANK_EXAMS } from "@/lib/mentor/v2/learner-context";

const lastWrong: AiHelpLastWrong = { questionId: 63875, stem: "Welche Befunde erwarten Sie bei einer Läsion…", selected: "Muskelatrophie" };
const kinds = (i: Partial<Parameters<typeof startersFor>[0]> = {}) => startersFor({ lastWrong, exam: "kenntnispruefung", v2: true, lang: "de", ...i }).map((s) => s.kind);

describe("the starters", () => {
  it("the learner's own first, then a medical topic, the date, and where to begin", () => {
    expect(kinds()).toEqual(["own_mistake", "topic", "dates", "today"]);
    expect(kinds({ lastWrong: null })).toEqual(["topic", "dates", "today"]);
  });
  it("without the bank route a medical topic would be refused, so none is offered", () => {
    expect(kinds({ v2: false })).toEqual(["own_mistake", "dates", "today"]);
  });
  it("each starter brings its own mode", () => {
    expect(startersFor({ lastWrong, exam: "pharma", v2: true, lang: "de" }).map((s) => s.mode)).toEqual(["explain", "facts", "facts", "study"]);
  });
  it("topic and date belong to the learner's exam; an unknown exam reads as the account default", () => {
    const texts = (exam: (typeof BANK_EXAMS)[number] | null, lang: "de" | "en" | "ru" = "de") => startersFor({ lastWrong: null, exam, v2: true, lang, now: new Date("2026-12-25T10:00:00Z") }).slice(0, 2).map((s) => s.text);
    expect(texts("kenntnispruefung")).toEqual(["Welche Stadien nach Fontaine gelten als kritische Ischämie?", "Wann ist der nächste SIP4a-Termin und bis wann kann ich mich anmelden?"]);
    expect(texts("kmp_innsbruck")).toEqual(["Welches Medikament eignet sich bei Parkinson mit Halluzinationen?", "Bis wann muss ich mich für den Stichprobentest am 3. Februar 2027 in Innsbruck anmelden?"]);
    expect(texts("pharma")).toEqual(["Wie wirkt Rivaroxaban?", "Wann ist die nächste Prüfung in Rezeptierkunde und bis wann kann ich mich anmelden?"]);
    expect(texts(null)).toEqual(texts("kenntnispruefung"));
    expect(texts("pharma", "ru")).toEqual(texts("pharma", "en"));
    expect(texts("pharma", "en")[1]).toBe("When is the next Rezeptierkunde exam (pharmacology) and what is the registration deadline?");
  });
  it("the Stichprobentest starter carries the next official sitting itself; without one it asks for the date", () => {
    const text = (now: string, lang: "de" | "en" = "de") => startersFor({ lastWrong: null, exam: "kmp_innsbruck", v2: true, lang, now: new Date(now) })[1].text;
    expect(text("2027-02-03T10:00:00Z", "en")).toBe("What is the registration deadline for the Stichprobentest on 3 February 2027 in Innsbruck?");
    expect(text("2027-02-04T10:00:00Z")).toMatch(/am \d+\. \p{L}+ 2027 in (Wien|Graz) anmelden\?$/u);
    expect(text("2031-01-01T10:00:00Z")).toBe("Wann ist der nächste Stichprobentest und bis wann kann ich mich anmelden?");
  });
  it("the topic's word survives the search filter and its free question is in the free set", () => {
    for (const exam of BANK_EXAMS) {
      const t = TOPIC_STARTERS[exam];
      expect(sanitizeKeywords(t.de)).toContain(t.keyword);
      expect(freeSetIds(exam)).toContain(t.freeId);
    }
  });
});

describe("the own mistake is an entry from the card", () => {
  const own = startersFor({ lastWrong, exam: "kenntnispruefung", v2: true, lang: "de" })[0];
  it("asks the card's own question", () => expect(own.text).toBe("Warum ist meine Antwort falsch?"));
  it("the same context and the same request fields", () => {
    const card = parseMentorEntry(mentorEntryHref({ mode: "explain", from: "question", questionId: 63875, answered: true, selectedOptionText: "Muskelatrophie" }).split("?")[1]);
    expect(startEntry(own.question!)).toEqual(card);
    const request = (e: typeof card) => buildChatRequest({ text: own.text, lang: "de", mode: e.mode, questionId: e.questionId, answered: e.answered, entry: e.entry, selectedOptionText: e.selectedOptionText, clientRequestId: "x" });
    expect(request(startEntry(own.question!))).toEqual({ message: own.text, lang: "de", mode: "explain", client_request_id: "x", entry: "question", question_id: 63875, selected_option_text: "Muskelatrophie", answered: true });
  });
  it("a choice that was too long is left out", () => {
    expect(startEntry({ id: 1, stem: "x", selected: null })).not.toHaveProperty("selectedOptionText");
  });
});

describe("what the page shows", () => {
  it("follows the balance", () => {
    const ready = (state: string) => ({ status: "ready" as const, state: state as never });
    expect(startPhase({ status: "loading" }, false)).toBe("loading");
    expect(startPhase({ status: "error" }, false)).toBe("write");
    expect(startPhase(ready("ok"), false)).toBe("write");
    expect(startPhase(ready("low"), false)).toBe("write");
    expect(startPhase(ready("none"), false)).toBe("no_credits");
    expect(startPhase(ready("exhausted"), false)).toBe("no_credits");
    expect(startPhase(ready("resting"), true)).toBe("paused");
    expect(startPhase(ready("ok"), true)).toBe("paused");
  });
  it("the line names only sources this learner's answers come from", () => {
    expect(aboutLine("de", { v2: true, paid: true })).toBe("Medizinische Themen, Ihre Übungsfragen, Termine und Fristen. Antworten aus der MedPrüf-Fragenbank und von offiziellen Seiten.");
    expect(aboutLine("de", { v2: true, paid: false })).toContain("freien Übungsfragen");
    expect(aboutLine("de", { v2: false, paid: true })).not.toMatch(/[Mm]edizinische/);
  });
});

describe("copy rules", () => {
  const strings = (v: unknown): string[] => typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];
  const all = [...strings(MENTOR_START_COPY), ...Object.values(TOPIC_STARTERS).flatMap((t) => [t.de, t.en])];
  it("no dash, no exclamation mark, nothing promised, nothing given away, no number", () => {
    expect(all.length).toBeGreaterThan(20);
    for (const s of all) expect(s).not.toMatch(/[–—!]|kostenlos|gratis|Fragen Sie uns|echte Prüfungsfrage|real exam|garantier|guarantee|€|\d\d/i);
  });
  it("German and English hold the same keys", () => expect(Object.keys(MENTOR_START_COPY.en)).toEqual(Object.keys(MENTOR_START_COPY.de)));
});

describe("events", () => {
  it("carry one fixed word for the starter, never text", () => {
    expect(isMentorClientEvent("mentor_start_shown")).toBe(true);
    expect(isMentorClientEvent("mentor_start_tap")).toBe(true);
    for (const starter of ["own_mistake", "topic", "dates", "today"]) expect(mentorEventData({ starter, text: "Muskelatrophie" })).toEqual({ starter });
    expect(mentorEventData({ starter: "Warum ist meine Antwort falsch?" })).toEqual({});
  });
});
