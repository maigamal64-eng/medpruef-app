import { describe, expect, it } from "vitest";
import { ANSWER_PAGES } from "@/lib/answer-pages/registry";

describe("Graz on the page about Rezeptierkunde and Gerichtsmedizin", () => {
  it("names the official statement with its source", () => {
    const page = ANSWER_PAGES.find((p) => p.slug.includes("nach-stichprobentest-rezeptierkunde"))!;
    const text = JSON.stringify(page);
    expect(text).not.toMatch(/keine Quelle gelesen|no source on Rezeptierkunde/);
    expect(text).toContain("Die Med Uni Graz nennt für die Humanmedizin nach beiden möglichen Ergebnissen des Stichprobentests zwei Prüfungen, Rezeptierkunde (Pharmakologie) und Gerichtliche Medizin. Welche weiteren Auflagen für Sie gelten, steht in Ihrem Bescheid.");
    expect(text).toContain("For human medicine, Med Uni Graz lists two exams after either result on the Stichprobentest, Rezeptierkunde (pharmacology) and Gerichtliche Medizin (forensic medicine). Your written decision sets out any other requirements that apply to you.");
    expect(text).toContain('"href":"https://www.medunigraz.at/beratung-information/nostrifizierung"');
  });
});
