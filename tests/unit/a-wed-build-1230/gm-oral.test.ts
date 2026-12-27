import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ANSWER_PAGES, ANSWER_DATA } from "@/lib/answer-pages/registry";
import { fill } from "@/lib/answer-pages/schema";
import { CALENDAR_DATA, GM_FACTS, selectCalendarEntries } from "@/lib/exam-calendar";
import { EXAM_FORMAT_DATA } from "@/lib/exam-formats";
import { gmCopy } from "@/lib/gm-practice/copy";
import facts from "../../../content/mentor-facts/pharma.json";

// gm-format-1230: the university's own page says the Vienna Gerichtsmedizin exam is oral.
const PAGE_URL = "https://gerichtsmedizin.meduniwien.ac.at/studium-aus-und-weiterbildung/nostrifikation/";
const root = path.resolve(__dirname, "../../..");

/** Every sentence that said Vienna publishes no format, in both languages. */
const OLD = [
  /beschreiben die öffentlichen Wiener Unterlagen/, /public Vienna documents (MedPrüf checked )?(describe|do not)/i,
  /Wien: Format (und Dauer offen|nicht öffentlich bestätigt)/, /Vienna: format (and duration unconfirmed|not publicly confirmed)/,
  /kein bestätigtes Format/, /bestätigen weder Fragenformat/, /do(es)? not confirm (its Vienna format|format, question)/i,
  /beschreiben das Prüfungsformat nicht/, /do not describe the exam format/, /Format und Bestehensgrenze nennen die Quellen/,
  /Gerichtsmedizin: (Wien )?format not (stated|published)/i, /nennt keines der gelesenen öffentlichen Dokumente Prüfungsformat/,
  /none of the public documents read states the exam format/, /Gerichtsmedizin: not officially described/, /no official Wien format description read/,
  /Gerichtsmedizin format is still not officially described/, /Vienna's format is not published/, /wien-not-published/, /gm-only-registration/,
];

function files(dir: string): string[] {
  return readdirSync(path.join(root, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(root, rel)).isDirectory()) return files(rel);
    return /\.(tsx?|json|mjs|md)$/.test(name) ? [rel] : [];
  });
}

describe("Vienna Gerichtsmedizin is oral", () => {
  it("no page, mentor fact, official file or SoT line still says that no format is published", () => {
    const hits: string[] = [];
    // The changelog is history and is never edited.
    const all = [...files("src"), ...files("content"), ...files("scripts/date-watch/official"), "MEDPRUF-SOT.md"].filter((f) => f !== "src/lib/changelog.ts");
    for (const file of all) {
      readFileSync(path.join(root, file), "utf8").split("\n").forEach((line, i) => {
        for (const re of OLD) if (re.test(line)) hits.push(`${file}:${i + 1} ${re}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it("the two articles say it with the university page as source", () => {
    const source = Object.entries(ANSWER_DATA.sources).find(([, s]) => s.url === PAGE_URL);
    expect(source?.[1]).toMatchObject({ read_on: "2026-12-27" });
    for (const slug of ["rezeptierkunde-gerichtsmedizin-pflichtpruefungen", "rezeptierkunde-gerichtsmedizin-pruefungswoche-lernplan"]) {
      const page = ANSWER_PAGES.find((p) => p.slug === slug)!;
      const oral = page.claims.find((c) => c.source_id === source?.[0]);
      expect(oral, slug).toMatchObject({ status: "official", quote: "Die Prüfungen finden mündlich" });
      const section = page.sections.find((s) => s.heading.de === "Gerichtsmedizin in Wien")!;
      expect(section.claims).toContain(oral?.id);
      expect(fill(section.paragraphs[0].de)).toMatch(/mündlich/);
      expect(fill(section.paragraphs[0].en)).toMatch(/\boral\b/);
      // The speaking exercise needs its availability check, which static article text cannot make.
      expect(JSON.stringify(page)).not.toMatch(/mündliche Übung|oral exercise/);
    }
    const faq = ANSWER_PAGES.flatMap((p) => p.faq).find((f) => f.kind === "text" && f.q.de === "Ist die Gerichtsmedizin-Prüfung in Wien mündlich?");
    expect(faq?.kind === "text" && faq.a.de).toMatch(/^Ja\./);
    expect(faq?.kind === "text" && faq.a.en).toMatch(/^Yes\./);
  });

  it("the format page, the subject page and the calendar agree and carry the source", () => {
    const rule = EXAM_FORMAT_DATA.rules.find((r) => r.id === "gm.format")!;
    const fact = GM_FACTS.find((f) => f.id === "gm.wien")!;
    for (const x of [rule, fact]) {
      expect(x.status).toBe("official");
      expect(x.title).toEqual({ de: "Wien: mündliche Prüfung laut Universität", en: "Vienna: oral exam according to the university" });
    }
    expect(fact.text).toEqual(rule.text);
    expect(EXAM_FORMAT_DATA.sources[rule.sourceId].url).toBe(PAGE_URL);
    expect(CALENDAR_DATA.sources[fact.sourceId].url).toBe(PAGE_URL);
    const entry = selectCalendarEntries({ now: new Date("2026-12-30T10:00:00Z"), exam: "gerichtsmedizin" })[0];
    expect(entry.format).toMatchObject({ format: "oral", status: "official", sourceUrl: PAGE_URL });
  });

  it("nothing states a duration, a number of questions or a pass mark for Vienna", () => {
    for (const id of ["gm.pass", "gm.late"]) expect(EXAM_FORMAT_DATA.rules.find((r) => r.id === id)?.status).toBe("not_confirmed");
    const rule = EXAM_FORMAT_DATA.rules.find((r) => r.id === "gm.format")!;
    for (const lang of ["de", "en"] as const) expect(rule.text[lang]).not.toMatch(/Minuten|minutes|Prozent|percent|\b14\b/);
    expect(gmCopy("de").reportedText).toMatch(/nicht amtlich/);
    expect(gmCopy("en").reportedText).toMatch(/not official/);
  });

  it("the mentor knows it from the university page and leaves duration and count open", () => {
    const fact = facts.find((f) => f.id === "gerichtsmedizin.format.wien-oral")!;
    expect(fact).toMatchObject({ verdict: "confirmed", status: "live", source_url: PAGE_URL, read_on: "2026-12-27", filing_university: "wien" });
    expect(fact.text_de).toMatch(/Dauer und Fragenzahl sind nicht genannt/);
    expect(fact.text_en).toMatch(/Duration and number of questions are not stated/);
    expect(fact.aliases).toEqual(expect.arrayContaining(["mündlich", "oral", "Hochmeister", "format"]));
  });

  it("our own questions are called practice next to the statement", () => {
    expect(gmCopy("de").bankNote).toMatch(/Die Prüfung in Wien ist mündlich;.*keine Liste von Prüfungsfragen\.$/);
    expect(gmCopy("en").bankNote).toMatch(/The Vienna exam is oral;.*not a list of exam questions\.$/);
  });

  it("the speaking exercise is named by the block that needs its availability check", () => {
    const sentence = gmCopy("de").pageOral;
    expect(sentence).toMatch(/mündliche Übung/);
    const block = readFileSync(path.join(root, "src/app/gm-practice/_parts/GmPracticeBlock.tsx"), "utf8");
    expect(block).toContain("c.pageOral");
    expect(readFileSync(path.join(root, "src/app/gerichtsmedizin/page.tsx"), "utf8")).toMatch(/available \? <GmPracticeBlock/);
    const users = files("src").filter((f) => readFileSync(path.join(root, f), "utf8").includes("pageOral"));
    expect(users.sort()).toEqual(["src/app/gm-practice/_parts/GmPracticeBlock.tsx", "src/lib/gm-practice/copy.ts"]);
  });
});
